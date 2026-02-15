const fs = require('fs');
const https = require('https');
const crypto = require('crypto');
const env = require('dotenv').parse(fs.readFileSync('.env','utf8'));
const keyData = JSON.parse(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY);

console.log('Testing GSC Service Account Key...');
console.log('Service Account Email:', keyData.client_email);
console.log('Key ID:', keyData.private_key_id);

// Create JWT
const now = Math.floor(Date.now() / 1000);
const header = {alg:'RS256',typ:'JWT'};
const payload = {iss:keyData.client_email,scope:'https://www.googleapis.com/auth/webmasters.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600};

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
const headerB64 = b64url(header);
const payloadB64 = b64url(payload);
const signingInput = headerB64 + '.' + payloadB64;

const sign = crypto.createSign('RSA-SHA256');
sign.update(signingInput);
const signature = sign.sign(keyData.private_key, 'base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
const jwt = signingInput + '.' + signature;

// Try to get token
const postData = 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt;
const req = https.request({hostname:'oauth2.googleapis.com',path:'/token',method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(postData)}});

let response_received = false;
req.on('response', r => {
  let data='';
  r.on('data',d=>data+=d);
  r.on('end',()=>{
    response_received = true;
    const parsed=JSON.parse(data);
    if(parsed.access_token) {
      console.log('\n✓ KEY IS VALID');
      console.log('✓ Service account can authenticate with Google OAuth');
    } else {
      console.log('\n✗ AUTH FAILED');
      console.log('Error:', parsed.error);
      console.log('Description:', parsed.error_description);
    }
    process.exit(0);
  });
});

req.on('error', e => {
  console.log('✗ Network error:', e.message);
  process.exit(1);
});

setTimeout(() => {
  if (!response_received) {
    console.log('✗ Request timeout - no response from Google');
    process.exit(1);
  }
}, 10000);

req.write(postData);
req.end();
