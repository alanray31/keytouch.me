"""Keytouch Cards API Lambda (API Gateway HTTP API, payload v2).

Routes (matched by path suffix, so /stripe/webhook and /api/stripe/webhook both work):
  POST .../checkout   -> reserve a card and create a Stripe Checkout Session
  POST .../webhook    -> Stripe webhook (signature verified on the raw body)
  POST .../assistant  -> Bedrock shopping assistant

Card status lifecycle (single DynamoDB table, key 'id'):
  active -> reserved (checkout) -> sold (paid webhook)
  reserved -> active (session expired / async payment failed / Stripe call failed / stale reservation)
  sold is never relisted automatically, including after a refund.

Env vars: TABLE_NAME, SITE_ORIGIN, STRIPE_SECRET_ARN, STRIPE_WEBHOOK_SECRET_ARN,
          optional RETURN_PATH (default '/'), BEDROCK_MODEL_ID.
"""
import os, json, hmac, hashlib, time, urllib.request, urllib.parse, base64, logging
import boto3
from botocore.exceptions import ClientError

log = logging.getLogger()
log.setLevel(logging.INFO)

D = boto3.resource('dynamodb').Table(os.environ['TABLE_NAME'])
SM = boto3.client('secretsmanager')
BED = boto3.client('bedrock-runtime', region_name=os.environ.get('AWS_REGION', 'us-east-1'))

SESSION_TTL = 1860          # Stripe requires expires_at >= 30 min out
RESERVE_TTL = SESSION_TTL + 600  # reservation outlives the session, so a stale reclaim never races a live session
SIG_TOLERANCE = 300
_SECRETS = {}
_SECRET_TTL = 300


def response(code, obj):
    return {'statusCode': code,
            'headers': {'content-type': 'application/json',
                        'access-control-allow-origin': os.environ.get('SITE_ORIGIN', 'https://keytouch.me'),
                        'access-control-allow-headers': 'content-type',
                        'access-control-allow-methods': 'POST,OPTIONS'},
            'body': json.dumps(obj)}


def secret(env_name):
    """Fetch a secret by the ARN/name held in env_name; cached for 5 min. Never logged."""
    ref = os.environ.get(env_name, '')
    if not ref:
        raise RuntimeError(f'{env_name} not configured')
    hit = _SECRETS.get(ref)
    if hit and time.time() - hit[1] < _SECRET_TTL:
        return hit[0]
    val = SM.get_secret_value(SecretId=ref)['SecretString'].strip()
    if val.startswith('{'):  # tolerate JSON-shaped secrets
        obj = json.loads(val)
        val = next((obj[k] for k in ('webhook_secret', 'secret_key', 'STRIPE_SECRET_KEY', 'value') if k in obj), '')
    _SECRETS[ref] = (val, time.time())
    return val


def stripe(method, path, params=None, idem=None):
    data = urllib.parse.urlencode(params).encode() if params else None
    headers = {'Authorization': 'Bearer ' + secret('STRIPE_SECRET_ARN')}
    if data:
        headers['Content-Type'] = 'application/x-www-form-urlencoded'
    if idem:
        headers['Idempotency-Key'] = idem
    req = urllib.request.Request('https://api.stripe.com/v1' + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=12) as r:
        return json.load(r)


def handler(event, context):
    path = event.get('rawPath', '')
    method = event.get('requestContext', {}).get('http', {}).get('method', '')
    if method == 'OPTIONS':
        return response(204, {})
    if method == 'GET' and path.endswith('/catalog'):
        return catalog()
    if method != 'POST':
        return response(405, {'error': 'Method not allowed'})
    raw = event.get('body', '') or ''
    if event.get('isBase64Encoded'):
        raw = base64.b64decode(raw).decode('utf-8')
    if path.endswith('/webhook'):
        if len(raw) > 512000:
            return response(413, {'error': 'Request too large'})
        return webhook(event, raw)
    if len(raw) > 16000:
        return response(413, {'error': 'Request too large'})
    try:
        data = json.loads(raw or '{}')
        if not isinstance(data, dict):
            raise ValueError
    except ValueError:
        return response(400, {'error': 'Invalid JSON'})
    if path.endswith('/assistant'):
        return assistant(data)
    if path.endswith('/checkout'):
        return checkout(data)
    return response(404, {'error': 'Not found'})


# ---------------------------------------------------------------- catalog (public read)
PUBLIC_FIELDS = ('id', 'name', 'description', 'grade', 'cert', 'price', 'images', 'status')
LISTED = ('active', 'reserved', 'sold')


def _plain(v):
    if isinstance(v, list):
        return [_plain(x) for x in v]
    if hasattr(v, 'as_integer_ratio') and not isinstance(v, (int, float)):  # Decimal
        return int(v) if v == int(v) else float(v)
    return v


def _scan_all(limit=500):
    items, kw = [], {}
    while len(items) < limit:
        page = D.scan(**kw)
        items += page.get('Items', [])
        if 'LastEvaluatedKey' not in page:
            break
        kw['ExclusiveStartKey'] = page['LastEvaluatedKey']
    return items[:limit]


def catalog():
    try:
        out = []
        for i in _scan_all():
            if i.get('status') not in LISTED:
                continue  # drafts are never exposed
            row = {k: _plain(i[k]) for k in PUBLIC_FIELDS if k in i}
            if row['status'] == 'reserved':
                row['status'] = 'on_hold'
            out.append(row)
        out.sort(key=lambda r: (r['status'] != 'active', r.get('name', '')))
        r = response(200, {'items': out})
        r['headers']['cache-control'] = 'public, max-age=20'
        return r
    except Exception:
        log.exception('catalog_failed')
        return response(503, {'error': 'Catalog unavailable'})


# ---------------------------------------------------------------- assistant
def assistant(data):
    m = data.get('message', '')
    if not isinstance(m, str) or len(m) > 500 or not m.strip():
        return response(400, {'error': 'Message must be 1-500 characters'})
    try:
        items = D.scan(ProjectionExpression='id,#n,description,grade,price,#s',
                       ExpressionAttributeNames={'#n': 'name', '#s': 'status'}, Limit=50).get('Items', [])
        inventory = [{'id': i.get('id'), 'name': i.get('name', ''), 'description': i.get('description', ''),
                      'grade': i.get('grade', ''), 'price_cents': int(i.get('price', 0)), 'status': i.get('status', '')}
                     for i in items if i.get('name') and i.get('status') == 'active']
        model = os.environ.get('BEDROCK_MODEL_ID', 'amazon.nova-lite-v1:0')
        prompt = ('You are the Keytouch Cards shopping concierge. Only recommend inventory listed below. '
                  'Never claim verification, availability, prices or policies beyond the data. '
                  'Do not request payment information. Be brief. Inventory: ' + json.dumps(inventory) +
                  '\nCustomer: ' + m)
        result = BED.converse(modelId=model, messages=[{'role': 'user', 'content': [{'text': prompt}]}],
                              inferenceConfig={'maxTokens': 250, 'temperature': 0.2})
        reply = ' '.join(x.get('text', '') for x in result['output']['message']['content'])
        return response(200, {'reply': reply})
    except Exception:
        log.exception('assistant_failed')
        return response(503, {'error': 'AI assistant is unavailable; browse the catalog instead.'})


# ---------------------------------------------------------------- checkout
def checkout(data):
    cid = data.get('id', '')
    if not isinstance(cid, str) or not cid or len(cid) > 80:
        return response(400, {'error': 'Invalid card'})
    now = int(time.time())
    try:
        item = D.get_item(Key={'id': cid}, ConsistentRead=True).get('Item')
        if not item or item.get('status') not in ('active', 'reserved'):
            return response(409, {'error': 'Card not available'})
        token = f'{cid}-{now}-{os.urandom(4).hex()}'
        # Reserve atomically. A reservation whose window has passed (session long expired) can be reclaimed.
        D.update_item(
            Key={'id': cid},
            UpdateExpression='SET #s=:r, reserved_until=:u, reservation=:tok REMOVE checkout_session',
            ConditionExpression='#s=:a OR (#s=:r AND reserved_until < :now)',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':r': 'reserved', ':u': now + RESERVE_TTL, ':a': 'active',
                                       ':now': now, ':tok': token})
    except ClientError as e:
        if e.response['Error']['Code'] == 'ConditionalCheckFailedException':
            return response(409, {'error': 'Card already reserved'})
        log.exception('reserve_failed')
        return response(503, {'error': 'Checkout unavailable'})

    origin = os.environ['SITE_ORIGIN'].rstrip('/')
    ret = os.environ.get('RETURN_PATH', '/')
    params = {
        'mode': 'payment',
        'success_url': f'{origin}{ret}?payment=success&session_id={{CHECKOUT_SESSION_ID}}',
        'cancel_url': f'{origin}{ret}?payment=cancel',
        'expires_at': str(now + SESSION_TTL),
        'client_reference_id': cid,
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': str(int(item['price'])),
        'line_items[0][price_data][product_data][name]': (str(item.get('name', 'Card')) + ' ' + str(item.get('grade', ''))).strip()[:250],
        'line_items[0][quantity]': '1',
        'metadata[card_id]': cid,
        'metadata[reservation]': token,
        'payment_intent_data[metadata][card_id]': cid,
        'payment_method_types[0]': 'card',
        'shipping_address_collection[allowed_countries][0]': 'US',
    }
    try:
        session = stripe('POST', '/checkout/sessions', params, idem='keytouch-' + token)
    except Exception:
        log.exception('stripe_session_failed card=%s', cid)
        _release(cid, token_val=token)  # don't leave the card stuck reserved
        return response(503, {'error': 'Checkout unavailable; please try later'})
    try:  # record session id so expiry/failure webhooks can release only *this* reservation
        D.update_item(Key={'id': cid}, UpdateExpression='SET checkout_session=:sid',
                      ConditionExpression='reservation=:tok',
                      ExpressionAttributeValues={':sid': session['id'], ':tok': token})
    except ClientError:
        log.warning('session_link_skipped card=%s', cid)
    return response(200, {'url': session['url']})


def _release(cid, token_val=None, session_id=None):
    """reserved -> active, only if the reservation still belongs to the given token/session."""
    if token_val:
        cond, vals = 'reservation=:k', {':k': token_val}
    else:
        cond, vals = 'checkout_session=:k', {':k': session_id}
    vals.update({':r': 'reserved', ':a': 'active'})
    try:
        D.update_item(Key={'id': cid},
                      UpdateExpression='SET #s=:a REMOVE reserved_until, reservation, checkout_session',
                      ConditionExpression='#s=:r AND ' + cond,
                      ExpressionAttributeNames={'#s': 'status'}, ExpressionAttributeValues=vals)
        log.info('released card=%s', cid)
    except ClientError as e:
        if e.response['Error']['Code'] != 'ConditionalCheckFailedException':
            raise
        log.info('release_noop card=%s', cid)  # already sold, relisted, or re-reserved by someone else


# ---------------------------------------------------------------- webhook
def verify_signature(header, raw, key, now=None):
    parts = [x.split('=', 1) for x in (header or '').split(',') if '=' in x]
    ts = next((v for k, v in parts if k == 't'), '')
    sigs = [v for k, v in parts if k == 'v1']
    if not ts.isdigit() or not sigs or not key:
        return False
    if abs((now or time.time()) - int(ts)) > SIG_TOLERANCE:
        return False
    expected = hmac.new(key.encode(), (ts + '.' + raw).encode('utf-8'), hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, s) for s in sigs)


def webhook(event, raw):
    headers = {k.lower(): v for k, v in (event.get('headers') or {}).items()}
    try:
        key = secret('STRIPE_WEBHOOK_SECRET_ARN')
    except Exception:
        log.exception('webhook_secret_unavailable')
        return response(500, {'error': 'Webhook not configured'})  # Stripe retries
    if not verify_signature(headers.get('stripe-signature', ''), raw, key):
        log.warning('webhook_bad_signature')
        return response(400, {'error': 'Invalid signature'})
    try:
        evt = json.loads(raw)
        etype, obj = evt['type'], evt['data']['object']
    except (ValueError, KeyError, TypeError):
        return response(400, {'error': 'Malformed event'})
    log.info('webhook event=%s type=%s', evt.get('id'), etype)
    try:
        handle_event(etype, obj)
    except Exception:
        log.exception('webhook_processing_failed event=%s', evt.get('id'))
        return response(500, {'error': 'Processing failed'})  # transient -> Stripe retries
    return response(200, {'received': True})


def handle_event(etype, obj):
    if etype.startswith('checkout.session.'):
        cid = (obj.get('metadata') or {}).get('card_id')
        if not cid:
            return
        sid = obj.get('id')
        if etype in ('checkout.session.completed', 'checkout.session.async_payment_succeeded'):
            if obj.get('payment_status') == 'paid':
                _mark_sold(cid, obj)
            elif etype == 'checkout.session.completed':
                # Delayed payment method: hold the card for up to 7 days pending the async result.
                try:
                    D.update_item(Key={'id': cid}, UpdateExpression='SET reserved_until=:u',
                                  ConditionExpression='#s=:r AND checkout_session=:sid',
                                  ExpressionAttributeNames={'#s': 'status'},
                                  ExpressionAttributeValues={':u': int(time.time()) + 7 * 86400, ':r': 'reserved', ':sid': sid})
                except ClientError as e:
                    if e.response['Error']['Code'] != 'ConditionalCheckFailedException':
                        raise
        elif etype in ('checkout.session.expired', 'checkout.session.async_payment_failed'):
            _release(cid, session_id=sid)
        return
    if etype == 'charge.refunded':
        cid = (obj.get('metadata') or {}).get('card_id')
        if not cid and obj.get('payment_intent'):
            pi = stripe('GET', '/payment_intents/' + urllib.parse.quote(obj['payment_intent']))
            cid = (pi.get('metadata') or {}).get('card_id')
        if not cid:
            log.warning('refund_without_card charge=%s', obj.get('id'))
            return
        state = 'full' if obj.get('refunded') else 'partial'
        # Record only. A refunded unique card is NOT relisted automatically; the owner decides.
        D.update_item(Key={'id': cid}, UpdateExpression='SET refund_status=:s, refunded_amount=:a, refund_charge=:c',
                      ConditionExpression='attribute_exists(id)',
                      ExpressionAttributeValues={':s': state, ':a': int(obj.get('amount_refunded', 0)), ':c': obj.get('id')})
        log.info('refund_recorded card=%s state=%s', cid, state)


def _mark_sold(cid, obj):
    sid = obj['id']
    try:
        D.update_item(
            Key={'id': cid},
            UpdateExpression='SET #s=:sold, paid_session=:sid, paid_amount=:amt, paid_at=:t, payment_intent=:pi '
                             'REMOVE reserved_until, reservation',
            # sold from our reservation, or a duplicate delivery of the same session
            ConditionExpression='(#s=:r AND checkout_session=:sid) OR (#s=:sold AND paid_session=:sid) '
                                'OR (#s=:r AND attribute_not_exists(checkout_session))',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':sold': 'sold', ':r': 'reserved', ':sid': sid,
                                       ':amt': int(obj.get('amount_total') or 0), ':t': int(time.time()),
                                       ':pi': obj.get('payment_intent') or ''})
        log.info('sold card=%s session=%s', cid, sid)
    except ClientError as e:
        if e.response['Error']['Code'] != 'ConditionalCheckFailedException':
            raise
        # Paid, but the card is no longer held by this session (relisted, or sold to someone else).
        # Return 200 so Stripe stops retrying, and raise a loud log line for a CloudWatch alarm.
        log.error('OVERSELL_RISK card=%s session=%s payment_intent=%s - refund or fulfil manually',
                  cid, sid, obj.get('payment_intent'))
