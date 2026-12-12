"""Keytouch Cards API Lambda (API Gateway HTTP API, payload v2).

Routes (matched by path suffix, so /stripe/webhook and /api/stripe/webhook both work):
  GET  .../catalog    -> public listing (drafts never exposed)
  POST .../checkout   -> reserve 1-5 cards ({"id": ...} or {"ids": [...]}) and create one Stripe Checkout Session
  POST .../webhook    -> Stripe webhook (signature verified on the raw body)
  POST .../assistant  -> Maggie, the Bedrock shopping assistant (maggie.py, knowledge_data.py)

Card status lifecycle (single DynamoDB table, key 'id'):
  active -> reserved (checkout) -> sold (paid webhook)
  reserved -> active (session expired / async payment failed / Stripe call failed / stale reservation)
  sold is never relisted automatically, including after a refund.

Env vars: TABLE_NAME, SITE_ORIGIN, STRIPE_SECRET_ARN, STRIPE_WEBHOOK_SECRET_ARN,
          optional RETURN_PATH (default '/'), BEDROCK_MODEL_ID (fallback model), MAGGIE_MODEL_ID (preferred model).
"""
import os, json, hmac, hashlib, time, urllib.request, urllib.parse, urllib.error, base64, logging
import boto3
from botocore.exceptions import ClientError

import maggie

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
    try:
        with urllib.request.urlopen(req, timeout=12) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            err = json.load(e).get('error', {})
            log.error('stripe_error status=%s type=%s code=%s param=%s message=%s', e.code, err.get('type'),
                      err.get('code'), err.get('param'), str(err.get('message', ''))[:300])
        except Exception:
            log.error('stripe_error status=%s', e.code)
        raise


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
PUBLIC_FIELDS = ('id', 'name', 'description', 'grade', 'cert', 'price', 'images', 'status',
                 'category', 'title', 'details', 'rookie', 'comp', 'shipping', 'sides')
MAX_CART = 5
TAX_CODE = 'txcd_99999999'  # Stripe: General - Tangible Goods
NO_RETURNS = 'All sales are final. No returns or exchanges.'  # Stripe metadata values are limited to 500 characters; 5 ids of <= 80 fit
LISTED = ('active', 'reserved', 'sold')


def _plain(v):
    if isinstance(v, list):
        return [_plain(x) for x in v]
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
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


def public_items():
    """Rows the public may see: drafts never; expired holds shown as for sale; private fields removed."""
    now = int(time.time())
    out = []
    for i in _scan_all():
        if i.get('status') not in LISTED:
            continue  # drafts are never exposed
        row = {k: _plain(i[k]) for k in PUBLIC_FIELDS if k in i}
        if row['status'] == 'reserved':
            # Same rule as checkout's reclaim condition: needs a reserved_until that has passed,
            # so a card isn't stuck on hold if Stripe's expiry webhook never arrived.
            row['status'] = 'active' if 'reserved_until' in i and int(i['reserved_until']) < now else 'on_hold'
        out.append(row)
    out.sort(key=lambda r: (r['status'] != 'active', r.get('name', '')))
    return out


def catalog():
    try:
        r = response(200, {'items': public_items()})
        r['headers']['cache-control'] = 'public, max-age=20'
        return r
    except Exception:
        log.exception('catalog_failed')
        return response(503, {'error': 'Catalog unavailable'})


# ---------------------------------------------------------------- assistant
def assistant(data):
    """Maggie, the virtual assistant (maggie.py). The message text is never logged."""
    m = data.get('message', '')
    if not isinstance(m, str) or len(m) > 500 or not m.strip():
        return response(400, {'error': 'Message must be 1-500 characters'})
    try:
        items, ok = public_items(), True
    except Exception:
        log.warning('maggie_catalog_unavailable')
        items, ok = [], False
    try:
        return response(200, maggie.answer(m.strip(), items, BED, catalog_ok=ok))
    except Exception as e:
        log.warning('assistant_failed type=%s', type(e).__name__)
        return response(503, {'error': 'Maggie is taking a short break. Browse the cards, or call or text Keytouch at 707-818-2526.'})


# ---------------------------------------------------------------- checkout
def _cart_ids(data):
    """Return a de-duplicated list of 1..MAX_CART card ids, or None if the request is invalid."""
    ids = data.get('ids', [data.get('id')] if 'id' in data else None)
    if not isinstance(ids, list) or not 1 <= len(ids) <= MAX_CART:
        return None
    out = []
    for cid in ids:
        if not isinstance(cid, str) or not cid or len(cid) > 80 or ',' in cid:
            return None
        if cid not in out:
            out.append(cid)
    return out


def _reserve(cid, token, now):
    """active -> reserved, atomically. Returns the item, or raises LookupError if unavailable."""
    item = D.get_item(Key={'id': cid}, ConsistentRead=True).get('Item')
    if not item or item.get('status') not in ('active', 'reserved'):
        raise LookupError(cid)
    try:
        # A reservation whose window has passed (session long expired) can be reclaimed.
        D.update_item(
            Key={'id': cid},
            UpdateExpression='SET #s=:r, reserved_until=:u, reservation=:tok REMOVE checkout_session',
            ConditionExpression='#s=:a OR (#s=:r AND reserved_until < :now)',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':r': 'reserved', ':u': now + RESERVE_TTL, ':a': 'active',
                                       ':now': now, ':tok': token})
    except ClientError as e:
        if e.response['Error']['Code'] == 'ConditionalCheckFailedException':
            raise LookupError(cid)
        raise
    return item


def checkout(data):
    ids = _cart_ids(data)
    if ids is None:
        return response(400, {'error': 'Invalid card'})
    now = int(time.time())
    token = f'{now}-{os.urandom(6).hex()}'
    items, held = [], []
    try:
        for cid in ids:
            items.append(_reserve(cid, token, now))  # price always comes from the table, never the browser
            held.append(cid)
    except LookupError as e:
        for cid in held:
            _release(cid, token_val=token)
        msg = 'Card already reserved' if len(ids) == 1 else f'A card in your cart is no longer available: {e.args[0]}'
        return response(409, {'error': msg, 'unavailable': e.args[0]})
    except Exception:
        log.exception('reserve_failed')
        for cid in held:
            _release(cid, token_val=token)
        return response(503, {'error': 'Checkout unavailable'})

    origin = os.environ['SITE_ORIGIN'].rstrip('/')
    ret = os.environ.get('RETURN_PATH', '/')
    params = {
        'mode': 'payment',
        'success_url': f'{origin}{ret}?payment=success&session_id={{CHECKOUT_SESSION_ID}}',
        'cancel_url': f'{origin}{ret}?payment=cancel',
        'expires_at': str(now + SESSION_TTL),
        'client_reference_id': ids[0],
        'metadata[card_id]': ids[0],           # kept for single-card sessions created before carts
        'metadata[card_ids]': ','.join(ids),
        'metadata[reservation]': token,
        'payment_intent_data[metadata][card_id]': ids[0],
        'payment_intent_data[metadata][card_ids]': ','.join(ids),
        # Stripe removed payment_method_types on Checkout Sessions (changelog 2026-09-30); this replaces it.
        'allowed_payment_method_types[0]': 'card',
        'shipping_address_collection[allowed_countries][0]': 'US',
        'shipping_options[0][shipping_rate_data][type]': 'fixed_amount',
        'shipping_options[0][shipping_rate_data][display_name]': 'Free U.S. shipping (USPS)',
        'shipping_options[0][shipping_rate_data][fixed_amount][amount]': '0',
        'shipping_options[0][shipping_rate_data][fixed_amount][currency]': 'usd',
        'shipping_options[0][shipping_rate_data][tax_behavior]': 'exclusive',
        # Stripe Tax: sales tax from the buyer's shipping address, added on top of the card price.
        # Tax is only charged in states registered in the Stripe Dashboard (Tax > Registrations).
        'automatic_tax[enabled]': 'true',
        'custom_text[submit][message]': NO_RETURNS + ' Tracking is emailed when your order ships by USPS.',
    }
    for n, item in enumerate(items):
        label = (str(item.get('title') or item.get('name', 'Card')) + ' ' + str(item.get('grade', ''))).strip()
        params.update({
            f'line_items[{n}][price_data][currency]': 'usd',
            f'line_items[{n}][price_data][unit_amount]': str(int(item['price'])),
            f'line_items[{n}][price_data][tax_behavior]': 'exclusive',
            f'line_items[{n}][price_data][product_data][tax_code]': TAX_CODE,
            f'line_items[{n}][price_data][product_data][name]': label[:250],
            f'line_items[{n}][quantity]': '1',
        })
    try:
        session = stripe('POST', '/checkout/sessions', params, idem='keytouch-' + token)
    except Exception:
        log.exception('stripe_session_failed cards=%s', ','.join(ids))
        for cid in ids:
            _release(cid, token_val=token)  # don't leave cards stuck reserved
        return response(503, {'error': 'Checkout unavailable; please try later'})
    for cid in ids:  # record session id so expiry/failure webhooks can release only *this* reservation
        try:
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


def card_ids(metadata):
    """Card ids from Stripe metadata: 'card_ids' (comma list) for carts, else the older single 'card_id'."""
    md = metadata or {}
    raw = md.get('card_ids') or md.get('card_id') or ''
    return [c for c in raw.split(',') if c][:MAX_CART]


def handle_event(etype, obj):
    if etype.startswith('checkout.session.'):
        sid = obj.get('id')
        for cid in card_ids(obj.get('metadata')):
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
        ids = card_ids(obj.get('metadata'))
        if not ids and obj.get('payment_intent'):
            pi = stripe('GET', '/payment_intents/' + urllib.parse.quote(obj['payment_intent']))
            ids = card_ids(pi.get('metadata'))
        if not ids:
            log.warning('refund_without_card charge=%s', obj.get('id'))
            return
        state = 'full' if obj.get('refunded') else 'partial'
        for cid in ids:
            # Record only. A refunded unique card is NOT relisted automatically; the owner decides.
            # For a multi-card order the amount is the order's refunded total.
            D.update_item(Key={'id': cid}, UpdateExpression='SET refund_status=:s, refunded_amount=:a, refund_charge=:c',
                          ConditionExpression='attribute_exists(id)',
                          ExpressionAttributeValues={':s': state, ':a': int(obj.get('amount_refunded', 0)), ':c': obj.get('id')})
            log.info('refund_recorded card=%s state=%s', cid, state)


def _mark_sold(cid, obj):
    sid = obj['id']
    try:
        D.update_item(
            Key={'id': cid},
            UpdateExpression='SET #s=:sold, paid_session=:sid, paid_amount=:amt, paid_at=:t, paid_tax=:tax, payment_intent=:pi '
                             'REMOVE reserved_until, reservation',
            # sold from our reservation, or a duplicate delivery of the same session
            ConditionExpression='(#s=:r AND checkout_session=:sid) OR (#s=:sold AND paid_session=:sid) '
                                'OR (#s=:r AND attribute_not_exists(checkout_session))',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':sold': 'sold', ':r': 'reserved', ':sid': sid,
                                       ':amt': int(obj.get('amount_total') or 0), ':t': int(time.time()),
                                       ':tax': int((obj.get('total_details') or {}).get('amount_tax') or 0),
                                       ':pi': obj.get('payment_intent') or ''})
        log.info('sold card=%s session=%s', cid, sid)
    except ClientError as e:
        if e.response['Error']['Code'] != 'ConditionalCheckFailedException':
            raise
        # Paid, but the card is no longer held by this session (relisted, or sold to someone else).
        # Return 200 so Stripe stops retrying, and raise a loud log line for a CloudWatch alarm.
        log.error('OVERSELL_RISK card=%s session=%s payment_intent=%s - refund or fulfil manually',
                  cid, sid, obj.get('payment_intent'))
