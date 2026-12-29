// TAM.TV: wiring. Config → store → services → domains → routes → pages.

import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Router, HttpError, send, html, redirect, serveStatic, rateLimiter, baseUrl, allowAnalytics } from './lib/http.js';
import { openStore } from './lib/store.js';
import { loadContent, londonToday } from './lib/content.js';
import { stripeClient } from './services/stripe.js';
import { mailer } from './services/mailer.js';
import { ticketsDomain } from './domain/tickets.js';
import { communityDomain } from './domain/community.js';
import { collectionsDomain } from './domain/collections.js';
import { raffleDomain } from './domain/raffle.js';
import { adminDomain, staffAuth } from './domain/admin.js';
import { legacyLinks } from './domain/legacy-links.js';
import { teamDomain } from './domain/team.js';
import { showsDomain } from './domain/shows.js';
import { bluesDomain } from './domain/blues.js';
import * as bluesPages from './views/blues.js';
import * as openMicPages from './views/open-mic.js';
import * as aiPages from './views/ai.js';
import * as showcasePages from './views/showcases.js';
import * as showcaseScreen from './views/showcase-screen.js';
import { showcaseDomain } from './domain/showcases.js';
import { serveMicrosite } from './views/showcase-site.js';
import { clubDomain } from './domain/club.js';
import { stageDomain } from './domain/stage.js';
import * as stagePages from './views/stage.js';
import { jomDomain } from './domain/jom.js';
import * as jomPages from './views/jom.js';
import { vendorsDomain } from './domain/vendors.js';
import * as foodPages from './views/food.js';
import * as foodPitch from './views/food-pitch.js';
import { liveDomain } from './domain/live.js';
import * as livePages from './views/live.js';
import * as clubPages from './views/club.js';
import { roomDomain } from './domain/room.js';
import * as roomPages from './views/room.js';
import { eventbritePublisher } from './services/eventbrite-publish.js';
import { socialPublisher } from './services/social.js';
import { showWriter } from './services/writer.js';
import { artistWriter } from './services/artist-writer.js';
import { webFetcher } from './services/artist-media.js';
import { enquiriesDomain } from './domain/enquiries.js';
import { conciergeService } from './services/concierge.js';
import { eventbriteLive } from './services/eventbrite-live.js';
import { readJson, text as cleanText } from './lib/http.js';
import * as pages from './views/pages.js';
import * as staff from './views/staff.js';
import * as pathwayPages from './views/pathways.js';
import { seoRoutes } from './views/seo.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const qr = createRequire(import.meta.url)('./lib/qr.cjs');

export function configFrom(env = process.env) {
  return {
    siteUrl: (env.SITE_URL || env.PUBLIC_URL || '').replace(/\/$/, ''),
    dataDir: path.resolve(env.DATA_DIR || path.join(ROOT, 'data')),
    adminToken: env.ADMIN_TOKEN || '',
    doorToken: env.DOOR_TOKEN || '',
    stripeKey: env.STRIPE_SECRET_KEY || '',
    stripeApi: env.STRIPE_API || 'https://api.stripe.com/v1',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    resendKey: env.RESEND_API_KEY || '',
    resendApi: env.RESEND_API || 'https://api.resend.com',
    mailFrom: env.MAIL_FROM || 'TAM <tickets@tam.tv>',
    mailReplyTo: env.MAIL_REPLY_TO || '',
    pinModeration: env.PIN_MODERATION !== 'off',
    // Google Analytics 4 measurement ID (G-…): loaded only for visitors who say yes on the cookie banner
    gaId: /^G-[A-Z0-9]{4,16}$/.test(env.GA_MEASUREMENT_ID || '') ? env.GA_MEASUREMENT_ID : '',
    // a Showcase Night microsite's own address
    showcaseHost: (env.SHOWCASE_HOST || 'showcase.tam.tv').toLowerCase(),
    jomHost: (env.JOM_HOST || 'jom.tam.tv').toLowerCase(), // JOM Youth Music × TAM: the acts' pages
    shortDomain: (env.SHORT_DOMAIN || 'tam.tv').toLowerCase(), // molly.tam.tv: an artist's short link to their microverse
    holdMinutes: 30,
    mailGapMs: env.MAIL_GAP_MS !== undefined ? Number(env.MAIL_GAP_MS) : 600, // between newsletter emails (Resend's rate limit)
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    anthropicBaseUrl: env.ANTHROPIC_BASE_URL || '',
    aiModel: env.TAM_AI_MODEL || 'claude-opus-5-5',
    aiEffort: env.TAM_AI_EFFORT || 'low',
    agentDailyLimit: Number(env.AGENT_DAILY_LIMIT) || 1500,
    enquiriesTo: env.ENQUIRIES_TO || '',
    fanPledgeTarget: env.FAN_PLEDGE_TARGET || '50', // confirmed pledges a fan-started page needs before TAM makes the artist an offer
    stageCc: String(env.STAGE_CC || '').split(',').map((x) => x.trim()).filter(Boolean), // who gets a copy when an artist is invited to their page (Vivian, Sieng 29 Nov)
    staff: env.STAFF || '', // the team: "Vivian <vivian@…> ops; …" (src/domain/team.js)
    indexing: env.INDEXING === 'on', // only the real tam.tv: previews are never indexed
  };
}

export async function createApp({ env = process.env, now = () => Date.now(), contentDir } = {}) {
  const cfg = configFrom(env);
  // FESTIVAL_HOME_SALES=on (live tam.tv): a festival with its own site (christmas.tam.tv) sells only there
  const content = loadContent(contentDir, { sellAtHome: env.FESTIVAL_HOME_SALES === 'on' });
  const store = await openStore(cfg.dataDir);
  if (!store.db.meta.secret) { store.db.meta.secret = crypto.randomBytes(32).toString('hex'); await store.save(); }
  cfg.siteUrl = cfg.siteUrl || content.site.url || 'http://localhost:3000';
  if (cfg.gaId || cfg.gtmId) allowAnalytics(); // Google's tag (still only after a yes on the cookie banner)

  // TAM's live Eventbrite listing outranks the schedule (src/services/eventbrite-live.js)
  const live = eventbriteLive({ content, dataDir: cfg.dataDir, organizer: env.EVENTBRITE_ORGANIZER || '33409225909',
    base: env.EVENTBRITE_BASE || 'https://www.eventbrite.co.uk', enabled: env.EVENTBRITE_SYNC !== 'off' });
  await live.start();

  const auth = staffAuth(cfg, store.db.meta.secret);
  const ctx = {
    db: store.db, save: store.save, saveImage: store.saveImage, uploadsDir: store.uploads, content, cfg, now, live,
    secret: store.db.meta.secret,
    today: () => londonToday(new Date(now())),
    stripe: stripeClient(cfg.stripeKey, cfg.stripeApi),
    mail: mailer({ key: cfg.resendKey, from: cfg.mailFrom, replyTo: cfg.mailReplyTo, api: cfg.resendApi }),
    base: (req) => baseUrl(req, env.SITE_URL ? cfg.siteUrl : ''),
    ...auth,
  };
  if (!cfg.stripeKey) ctx.stripe.enabled = false;
  // Named staff with emailed sign-in links; the admin and door codes still work.
  ctx.team = teamDomain(ctx, { isAdminCode: auth.isAdmin, isDoorCode: auth.isDoor });
  ctx.isAdmin = ctx.team.isAdmin;
  ctx.isDoor = ctx.team.isDoor;

  // The TAM Club: the email list and the loyalty card. Other domains give points through ctx.club.
  ctx.club = clubDomain(ctx);
  // The TAM Stage: every request to play becomes an act with its own microverse (A&R, as a game)
  ctx.artistWriter = artistWriter(cfg); // drafts an act's page from their EPK (Vivian, 27 Dec)
  // finds a photo for a page made from an email (their Spotify, Bandcamp, website or video). Only with the writer
  // switched on (never in tests, which stub it); ARTIST_PHOTO_FETCH=off turns it off.
  ctx.webFetch = cfg.anthropicKey && env.ARTIST_PHOTO_FETCH !== 'off' ? webFetcher() : null;
  ctx.stage = stageDomain(ctx);
  ctx.food = vendorsDomain(ctx); // the food and drink traders at Mercato Metropolitano: /food, claims, pre-orders for TAM nights
  ctx.jom = jomDomain(ctx); // JOM Youth Music × TAM: evergreen pages for every act, claimed by parents
  const tickets = ticketsDomain(ctx);
  const community = communityDomain(ctx);
  const onNow = liveDomain(ctx, tickets); // the big screen and self check-in (/screen, /checkin)
  const collections = collectionsDomain(ctx, tickets);
  ctx.markOrderPaid = collections.markPaid;
  const raffle = raffleDomain(ctx, tickets);
  ctx.links = legacyLinks(ctx);
  // Shows created in /shows, and where they're published
  const eventbrite = eventbritePublisher(ctx, { token: env.EVENTBRITE_TOKEN || '', api: env.EVENTBRITE_API || 'https://www.eventbriteapi.com/v3',
    organizer: env.EVENTBRITE_ORGANIZER || '33409225909', orgId: env.EVENTBRITE_ORG_ID || '', publicDir: path.join(ROOT, 'public'), uploadsDir: store.uploads });
  const social = socialPublisher(ctx, env);
  const shows = showsDomain(ctx, { tickets, eventbrite, social, writer: showWriter(cfg) });
  const showcase = showcaseDomain(ctx); // this week's Showcase Night line-up: presents under the tree
  ctx.showcase = showcase; // the home page shows the line-up carousel too
  const blues = bluesDomain(ctx); // The Great British Blues Jam: sign-ups, the wall, the big screen
  const room = ctx.room = roomDomain(ctx, { dir: contentDir || path.join(ROOT, 'content') }); // The Analogue Room: a daily escape room, worth club points
  const admin = adminDomain(ctx, { tickets, collections, raffle });
  const enquiries = enquiriesDomain(ctx);
  const d = { tickets, community, collections, raffle, admin, enquiries, qr };
  const concierge = conciergeService(ctx, d);
  d.concierge = concierge;

  const api = new Router();
  for (const dom of [tickets, community, collections, raffle, admin, enquiries, ctx.links, ctx.team, shows, blues, showcase, ctx.club, room, ctx.stage, ctx.jom, ctx.food, onNow]) dom.routes(api);

  // Ask TAM: one visitor turn, streamed to the page as server-sent events.
  const agentLimited = rateLimiter({ max: 20 });
  api.post('/api/agent', async (req, res) => {
    if (agentLimited(req)) throw new HttpError(429, 'You’ve asked a lot in a short time. Try again in a few minutes.');
    const body = await readJson(req, 64 * 1024);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    const emit = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    try {
      await concierge.respond({ history: body.history, pathway: cleanText(body.pathway, 40), page: cleanText(body.page, 200) }, emit);
    } catch (e) {
      if (!e.status) console.error('Concierge:', e);
      emit('error', { message: e.status ? e.message : 'Ask TAM hit a snag. Try again in a moment.' });
    }
    res.end();
  });

  const site = new Router();
  pages.routes(site, ctx, d);
  staff.routes(site, ctx, d);
  pathwayPages.routes(site, ctx, d);
  bluesPages.routes(site, ctx, blues, qr);
  openMicPages.routes(site, ctx); // TAM Open Mic: its own tab, like the Blues Jam (Vivian, 19 Dec)
  aiPages.routes(site, ctx, d); // /llms.txt and /whats-on.json, for AI assistants
  showcaseScreen.routes(site, ctx, showcase); // /sunday-showcases/screen and /control: the night itself
  showcasePages.routes(site, ctx, showcase); // /sunday-showcases: the call-out for artists
  clubPages.routes(site, ctx, qr); // /club, /newsletter, /club/manage
  stagePages.routes(site, ctx, ctx.stage); // /stage: discover acts, apply, microverses, A&R
  foodPitch.routes(site, ctx); // /food/partners (owners' presentation) and /food/manage/pitch (the team's notes): before /food/:slug
  foodPages.routes(site, ctx, ctx.food); // /food: the traders, pre-orders, /food/me and /food/manage
  jomPages.routes(site, ctx, ctx.jom); // /jom (and jom.tam.tv): JOM acts' permanent pages
  livePages.routes(site, ctx, onNow, qr); // /screen for the projector, /checkin for phones
  ctx.club.pageRoutes(site); // /c/…: newsletter link clicks
  roomPages.routes(site, ctx, room); // /analogue-room: today's escape room
  ctx.links.classify(site); // which old pages only the old site has
  seoRoutes(site, ctx);

  const limited = rateLimiter({ max: 60 });
  const siteHost = (() => { try { return new URL(cfg.siteUrl).host.toLowerCase(); } catch { return ''; } })();
  const requestHost = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();

  async function handle(req, res) {
    res.req = req;
    // Only the real address is indexed: the Railway preview and any other host stay out of search.
    const onShowcase = requestHost(req) === cfg.showcaseHost; // showcase.tam.tv, a Showcase Night microsite
    const onJom = requestHost(req) === cfg.jomHost; // jom.tam.tv: JOM Youth Music × TAM
    req.indexable = cfg.indexing && (requestHost(req) === siteHost || onShowcase || onJom);
    if (!req.indexable) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    // molly.tam.tv: a short, social-friendly address for an artist's microverse. Any other
    // name under tam.tv that reaches this site (the wildcard) goes to the home page.
    const host = requestHost(req).replace(/:\d+$/, '');
    if (host.endsWith(`.${cfg.shortDomain}`) && host !== siteHost && !onShowcase && !onJom) {
      const label = host.slice(0, -(cfg.shortDomain.length + 1));
      if (label && !label.includes('.') && label !== 'www') {
        const to = new URL(cfg.siteUrl);
        to.pathname = (p === '/' && ctx.stage.shortHref(label)) || (p === '/' ? '/' : p);
        to.search = url.search;
        return redirect(res, to.toString(), 302);
      }
    }
    try {
      if (p.startsWith('/api/')) {
        if (req.method === 'POST' && !p.startsWith('/api/admin') && p !== '/api/stripe/webhook' && limited(req)) {
          throw new HttpError(429, 'Too many requests. Try again in a few minutes.');
        }
        const m = api.match(req.method, p);
        if (!m) throw new HttpError(404, 'Not found.');
        return await m.handler(req, res, { url, params: m.params });
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        for (const [prefix, dir, cache] of [
          ['/css/', 'public/css', 'no-cache'], ['/js/', 'public/js', 'no-cache'], ['/shared/', 'shared', 'no-cache'],
          ['/img/', 'public/img', 'public, max-age=86400'],
          // Artists' story pages, each a folder with its own index.html (src/views/stage.js shows them on the microverse).
          ['/stories/', 'public/stories', 'public, max-age=3600'],
        ]) {
          if (p.startsWith(prefix) && await serveStatic(res, path.join(ROOT, dir), p.slice(prefix.length).replace(/(^|\/)$/, '$1index.html'), cache)) return;
        }
        if (/^\/stories\/[a-z0-9-]+$/.test(p)) return redirect(res, `${p}/`);
        if (p.startsWith('/uploads/') && await serveStatic(res, store.uploads, p.slice(9), 'public, max-age=86400')) return;
        if (p === '/favicon.ico') return serveStatic(res, path.join(ROOT, 'public/img'), 'favicon-48.png');
      }
      if (onShowcase && serveMicrosite(ctx, showcase, req, res, url)) return;
      if (onJom) {
        const j = jomPages.serveJom(ctx, ctx.jom, site, req, res, url);
        if (j === true) return;
        if (j) return await j.handler(req, res, { url, params: j.params });
      }
      const m = site.match(req.method, p);
      if (m) return await m.handler(req, res, { url, params: m.params });
      // Every page of the old www.tam.tv still answers at its address.
      const old = content.legacyBy.get(p) || content.legacyBy.get(p.replace(/\/$/, ''));
      if (old && (req.method === 'GET' || req.method === 'HEAD')) return pages.legacyPage(req, res, ctx, old);
      return html(res, pages.notFound(ctx), 404);
    } catch (e) {
      const status = e instanceof HttpError || e.status ? e.status : 500;
      if (status >= 500) console.error(e);
      const message = status >= 500 && !(e instanceof HttpError) ? 'Something went wrong. Please try again.' : e.message;
      if (p.startsWith('/api/')) return send(res, status, { error: message, ...(e.extra || {}) });
      return html(res, pages.errorPage(ctx, status, message), status);
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  return {
    store, ctx, server, handle, live,
    listen: (port, cb) => server.listen(port, cb),
  };
}

export { redirect };
