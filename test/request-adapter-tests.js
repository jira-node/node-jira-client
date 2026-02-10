import crypto from 'crypto';
import nock from 'nock';
import { request } from '../src/jira';

const BASE = 'http://jira.example.com';

describe('request() adapter', () => {
  afterEach(() => {
    nock.cleanAll();
  });

  it('makes a basic GET and returns response data', async () => {
    nock(BASE)
      .get('/test')
      .reply(200, { ok: true });

    const result = await request({ uri: `${BASE}/test` });
    expect(result).to.eql({ ok: true });
  });

  it('defaults method to GET', async () => {
    const scope = nock(BASE)
      .get('/default-method')
      .reply(200, 'ok');

    await request({ uri: `${BASE}/default-method` });
    expect(scope.isDone()).to.be.true;
  });

  it('sends POST with JSON body', async () => {
    const body = { summary: 'Test issue', description: 'A test' };

    nock(BASE)
      .post('/rest/api/2/issue', body)
      .reply(201, { id: '10001', key: 'TEST-1' });

    const result = await request({
      uri: `${BASE}/rest/api/2/issue`,
      method: 'POST',
      body,
    });

    expect(result).to.eql({ id: '10001', key: 'TEST-1' });
  });

  it('sends PUT with JSON body', async () => {
    const body = { summary: 'Updated summary' };

    nock(BASE)
      .put('/rest/api/2/issue/TEST-1', body)
      .reply(200, { ok: true });

    const result = await request({
      uri: `${BASE}/rest/api/2/issue/TEST-1`,
      method: 'PUT',
      body,
    });

    expect(result).to.eql({ ok: true });
  });

  it('sends DELETE request', async () => {
    nock(BASE)
      .delete('/rest/api/2/issue/TEST-1')
      .reply(204, '');

    const result = await request({
      uri: `${BASE}/rest/api/2/issue/TEST-1`,
      method: 'DELETE',
    });

    expect(result).to.eql('');
  });

  it('appends query string params', async () => {
    nock(BASE)
      .get('/rest/api/2/search')
      .query({ jql: 'project=TEST', maxResults: 50 })
      .reply(200, { issues: [] });

    const result = await request({
      uri: `${BASE}/rest/api/2/search`,
      qs: { jql: 'project=TEST', maxResults: 50 },
    });

    expect(result).to.eql({ issues: [] });
  });

  it('sends custom headers', async () => {
    nock(BASE, {
      reqheaders: {
        'X-Custom-Header': 'custom-value',
      },
    })
      .get('/test')
      .reply(200, { ok: true });

    const result = await request({
      uri: `${BASE}/test`,
      headers: { 'X-Custom-Header': 'custom-value' },
    });

    expect(result).to.eql({ ok: true });
  });

  it('sends Basic auth header', async () => {
    nock(BASE)
      .get('/test')
      .basicAuth({ user: 'myuser', pass: 'mypass' })
      .reply(200, { authenticated: true });

    const result = await request({
      uri: `${BASE}/test`,
      auth: { user: 'myuser', pass: 'mypass' },
    });

    expect(result).to.eql({ authenticated: true });
  });

  it('sends Basic auth with empty password', async () => {
    nock(BASE)
      .get('/test')
      .basicAuth({ user: 'myuser', pass: '' })
      .reply(200, { ok: true });

    const result = await request({
      uri: `${BASE}/test`,
      auth: { user: 'myuser' },
    });

    expect(result).to.eql({ ok: true });
  });

  it('sends Bearer auth header', async () => {
    nock(BASE, {
      reqheaders: {
        Authorization: 'Bearer my-jwt-token',
      },
    })
      .get('/test')
      .reply(200, { authenticated: true });

    const result = await request({
      uri: `${BASE}/test`,
      auth: { bearer: 'my-jwt-token' },
    });

    expect(result).to.eql({ authenticated: true });
  });

  it('signs request with OAuth 1.0a HMAC-SHA1', async () => {
    nock(BASE)
      .get('/test')
      .reply(function callback() {
        const authHeader = this.req.headers.authorization;
        // Verify the OAuth header is present and well-formed
        if (!authHeader || !authHeader.startsWith('OAuth ')) {
          return [401, { error: 'Missing OAuth header' }];
        }
        if (!authHeader.includes('oauth_consumer_key="consumer-key"')) {
          return [401, { error: 'Missing consumer key' }];
        }
        if (!authHeader.includes('oauth_signature_method="HMAC-SHA1"')) {
          return [401, { error: 'Wrong signature method' }];
        }
        if (!authHeader.includes('oauth_signature=')) {
          return [401, { error: 'Missing signature' }];
        }
        return [200, { oauth: true }];
      });

    const result = await request({
      uri: `${BASE}/test`,
      oauth: {
        consumer_key: 'consumer-key',
        consumer_secret: 'consumer-secret',
        token: 'access-token',
        token_secret: 'token-secret',
        signature_method: 'HMAC-SHA1',
      },
    });

    expect(result).to.eql({ oauth: true });
  });

  it('signs request with OAuth 1.0a RSA-SHA1 using the private key', async () => {
    // Generate a real RSA key pair so crypto.createSign succeeds
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    });

    nock(BASE)
      .get('/test')
      .reply(function callback() {
        const authHeader = this.req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('OAuth ')) {
          return [401, { error: 'Missing OAuth header' }];
        }
        if (!authHeader.includes('oauth_signature_method="RSA-SHA1"')) {
          return [401, { error: 'Wrong signature method' }];
        }
        if (!authHeader.includes('oauth_signature=')) {
          return [401, { error: 'Missing signature' }];
        }
        return [200, { rsa: true }];
      });

    const result = await request({
      uri: `${BASE}/test`,
      oauth: {
        consumer_key: 'consumer-key',
        consumer_secret: privateKey,
        token: 'access-token',
        token_secret: 'token-secret',
        signature_method: 'RSA-SHA1',
      },
    });

    expect(result).to.eql({ rsa: true });
  });

  it('does not send auth header when oauth is provided', async () => {
    // When oauth is present, the else-if auth branch should be skipped
    nock(BASE)
      .get('/test')
      .reply(function callback() {
        const authHeader = this.req.headers.authorization;
        if (authHeader && authHeader.startsWith('OAuth ')) {
          return [200, { oauth: true }];
        }
        return [401, { error: 'Expected OAuth header' }];
      });

    const result = await request({
      uri: `${BASE}/test`,
      oauth: {
        consumer_key: 'ck',
        consumer_secret: 'cs',
        token: 'tk',
        token_secret: 'ts',
        signature_method: 'HMAC-SHA1',
      },
      // This should be ignored when oauth is present
      auth: { bearer: 'should-not-appear' },
    });

    expect(result).to.eql({ oauth: true });
  });

  it('returns Buffer for binary response mode', async () => {
    const binaryContent = Buffer.from([0x89, 0x50, 0x4e, 0x47]); // PNG header bytes

    nock(BASE)
      .get('/attachment/content/12345')
      .reply(200, binaryContent, {
        'Content-Type': 'application/octet-stream',
      });

    const result = await request({
      uri: `${BASE}/attachment/content/12345`,
      json: false,
      encoding: null,
    });

    expect(Buffer.isBuffer(result)).to.be.true;
    expect(result[0]).to.eql(0x89);
    expect(result[1]).to.eql(0x50);
  });

  it('sends multipart form data', async () => {
    nock(BASE)
      .post('/rest/api/2/issue/TEST-1/attachments')
      .reply(function callback() {
        const contentType = this.req.headers['content-type'];
        if (!contentType || !contentType.includes('multipart/form-data')) {
          return [400, { error: 'Expected multipart/form-data' }];
        }
        return [200, { uploaded: true }];
      });

    const result = await request({
      uri: `${BASE}/rest/api/2/issue/TEST-1/attachments`,
      method: 'POST',
      formData: {
        file: Buffer.from('file content'),
      },
    });

    expect(result).to.eql({ uploaded: true });
  });

  it('respects timeout option', async () => {
    nock(BASE)
      .get('/test')
      .reply(200, { ok: true });

    const result = await request({
      uri: `${BASE}/test`,
      timeout: 5000,
    });

    expect(result).to.eql({ ok: true });
  });

  it('throws response data on non-2xx status', async () => {
    nock(BASE)
      .get('/test')
      .reply(404, { errorMessages: ['Issue does not exist'] });

    try {
      await request({ uri: `${BASE}/test` });
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).to.eql({ errorMessages: ['Issue does not exist'] });
    }
  });

  it('throws response data on 400 status', async () => {
    nock(BASE)
      .post('/rest/api/2/issue', { summary: '' })
      .reply(400, { errors: { summary: 'Summary is required' } });

    try {
      await request({
        uri: `${BASE}/rest/api/2/issue`,
        method: 'POST',
        body: { summary: '' },
      });
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).to.eql({ errors: { summary: 'Summary is required' } });
    }
  });

  it('throws response data on 500 status', async () => {
    nock(BASE)
      .get('/test')
      .reply(500, { message: 'Internal Server Error' });

    try {
      await request({ uri: `${BASE}/test` });
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).to.eql({ message: 'Internal Server Error' });
    }
  });

  it('throws raw error on network failure', async () => {
    nock(BASE)
      .get('/test')
      .replyWithError('Connection refused');

    try {
      await request({ uri: `${BASE}/test` });
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err.message).to.include('Connection refused');
    }
  });

  it('throws raw error on request timeout', async () => {
    nock(BASE)
      .get('/test')
      .delayConnection(2000)
      .reply(200, { ok: true });

    try {
      await request({
        uri: `${BASE}/test`,
        timeout: 100,
      });
      expect.fail('Should have thrown');
    } catch (err) {
      // Axios throws an error with code ECONNABORTED for timeouts
      expect(err.code).to.eql('ECONNABORTED');
    }
  });
});
