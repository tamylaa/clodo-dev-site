#!/usr/bin/env node

/**
 * Google Search Console OAuth Token Generator
 * Run this once to get your refresh token for automated access
 */

import { google } from 'googleapis';
import http from 'http';
import url from 'url';
import open from 'open';

const CLIENT_ID = process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('❌ Missing environment variables:');
  console.error('Set GOOGLE_SEARCH_CONSOLE_CLIENT_ID and GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET');
  process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(
  CLIENT_ID,
  CLIENT_SECRET,
  'http://localhost:3000/oauth2callback'
);

// Generate the authorization URL
const authUrl = oauth2Client.generateAuthUrl({
  access_type: 'offline',
  scope: ['https://www.googleapis.com/auth/webmasters.readonly'],
  prompt: 'consent' // Force refresh token
});

console.log('🔗 Opening browser for authorization...');
console.log('📋 Copy this URL if browser doesn\'t open:', authUrl);

// Start local server to receive callback
const server = http.createServer(async (req, res) => {
  const query = url.parse(req.url, true).query;

  if (query.code) {
    console.log('✅ Authorization code received!');

    try {
      // Exchange code for tokens
      const { tokens } = await oauth2Client.getToken(query.code);
      oauth2Client.setCredentials(tokens);

      console.log('\n🎉 Success! Your refresh token is:');
      console.log('='.repeat(50));
      console.log(tokens.refresh_token);
      console.log('='.repeat(50));

      console.log('\n📝 Add this to your .env file:');
      console.log(`GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN=${tokens.refresh_token}`);

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <h1>✅ Success!</h1>
        <p>Your refresh token has been generated.</p>
        <p>Check your terminal for the token and add it to your .env file.</p>
        <p>You can close this window now.</p>
      `);

      server.close();
      process.exit(0);

    } catch (error) {
      console.error('❌ Error getting tokens:', error);
      res.writeHead(500);
      res.end('<h1>Error getting tokens</h1>');
    }
  } else {
    res.writeHead(400);
    res.end('<h1>No authorization code received</h1>');
  }
});

server.listen(3000, () => {
  console.log('🌐 Local server started on http://localhost:3000');
  console.log('📱 Complete authorization in your browser...');

  // Try to open browser automatically
  open(authUrl).catch(() => {
    console.log('⚠️  Could not open browser automatically.');
    console.log('📋 Please visit this URL manually:', authUrl);
  });
});