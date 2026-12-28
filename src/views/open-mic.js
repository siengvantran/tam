// TAM Open Mic: its own tab on tam.tv, like the Blues Jam (Vivian, 19 Dec: "The open mic details should be a
// new tab on www.tam.tv like the Blues Jam. Coming Up should be at the bottom"). It used to live on
// friday.tam.tv, which is for Fridays. The free guest list RSVP is still run by friday.tam.tv's event pages.

import { html } from './html.js';
import { html as respond, redirect } from '../lib/http.js';
import { layout } from './layout.js';
import { placeLd } from './ai.js';
import { londonToUtc } from '../lib/content.js';
import { bookingData, bookingSection } from './sections.js';

export const PATH = '/open-mic';
export const isOpenMic = (x) => /\bopen mic\b/i.test(String(x && (x.title || x.name) || x || '')) && !/junior|youth|\bjom\b|christmas/i.test(String(x && (x.title || x.name) || x || ''));

const FNL = 'https://friday.tam.tv';
// Each date's free guest list RSVP page on friday.tam.tv
const RSVP = {
  '2027-01-13': '/events/tam-open-mic-hosted-by-dr-pat-hinds-a2e3c8e9-e97b-4023-938d-c86c62b709d2',
  '2027-01-27': '/events/tam-open-mic-hosted-by-dr-pat-hinds-07f8a63b-489f-49fb-8cb8-f15c100cfcbe',
  '2027-02-10': '/events/tam-open-mic-hosted-by-dr-pat-hinds-a1e86aca-0f8f-482f-8262-e12bad12010a',
  '2027-02-24': '/events/tam-open-mic-hosted-by-dr-pat-hinds-d854d62b-0c60-4ee7-a589-32d97c75e9d9',
  '2027-03-10': '/events/tam-open-mic-hosted-by-dr-pat-hinds-eeccad43-1d2e-46b0-b74f-68d9dbcec6bc',
  '2027-03-24': '/events/tam-open-mic-hosted-by-dr-pat-hinds-3e3a09a7-4d4d-4079-853f-5029adecc624',
};
export const rsvpFor = (date) => (RSVP[date] ? FNL + RSVP[date] : null);

const clock = (t) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  if (!m) return t || '';
  const h = +m[1] % 24;
  return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'am' : 'pm'}`;
};
const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function openMicNights(ctx) {
  return ctx.content.upcoming(ctx.today()).filter((n) => !n.festival && (n.series === 'open-mic' || isOpenMic(n)));
}

function page(ctx) {
  const nights = openMicNights(ctx);
  const next = nights[0];
  // Dates TAM's box office takes bookings for (a show in /shows sold by TAM, or a free guest list): booked right
  // here, not on another site (Vivian, 28 Dec: "we need to be able for people to get the ticket on that page directly")
  const selling = nights.filter((n) => n.sale);
  const bookHere = (n) => Boolean(n && n.sale);
  const nextRsvp = next && rsvpFor(next.date);
  const cta = (n, label) => (bookHere(n) ? html`<a class="btn hot" href="#book">${label}</a>` : rsvpFor(n.date) ? html`<a class="btn hot" href="${rsvpFor(n.date)}" target="_blank" rel="noopener">RSVP for the guest list ↗</a>` : '');
  const desc = 'TAM Open Mic, every second and fourth Wednesday at TAM, Mercato Metropolitano, Elephant & Castle. Hosted by harp guitarist Dr. Pat Hinds. Bring a song, a poem or your band. Free: RSVP for the guest list.';
  return layout(ctx, {
    title: 'TAM Open Mic', path: PATH, description: desc, og: '/img/og.jpg', bodyClass: 'open-mic',
    ...(selling.length ? { scripts: ['/js/festival.js'], tickets: '#book', data: { booking: { ...bookingData(ctx, selling, null), preselect: selling[0].slug, via: '' } } } : {}),
    jsonLd: { '@context': 'https://schema.org', '@type': 'EventSeries', name: 'TAM Open Mic', description: desc, url: `${ctx.cfg.siteUrl}${PATH}`,
      location: placeLd(ctx), organizer: { '@type': 'Organization', name: 'TAM, Temple of Art and Music', url: ctx.cfg.siteUrl },
      subEvent: nights.map((n) => ({ '@type': 'MusicEvent', name: 'TAM Open Mic, hosted by Dr. Pat Hinds', startDate: londonToUtc(n.date, n.doors || n.time || '18:45'),
        eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: placeLd(ctx),
        url: bookHere(n) ? `${ctx.cfg.siteUrl}${PATH}#book` : rsvpFor(n.date) || `${ctx.cfg.siteUrl}${PATH}`, isAccessibleForFree: true, performer: { '@type': 'Person', name: 'Dr. Pat Hinds' } })) },
    body: html`<section class="hero om-hero"><div class="wrap">
  <div class="label">Every second and fourth Wednesday · TAM</div>
  <h1 class="chrome">TAM Open Mic</h1>
  <p class="lede">Bring a song, a poem or your band, or come and listen. Hosted by harp guitarist Dr. Pat Hinds at TAM, Mercato Metropolitano, Elephant &amp; Castle. Free entry: RSVP for the guest list.</p>
  ${next ? html`<p class="om-next">Next one: <b>${longDate(next.date)}</b>, from ${clock(next.doors || next.time || '18:45')}.</p>` : ''}
  <div class="ctas">${next ? cta(next, 'Book your free place') : ''}<a class="btn ghost" href="#coming-up">Coming up</a></div>
</div></section>
${selling.length ? bookingSection(ctx, { nights: selling, single: selling.length === 1, heading: selling.length === 1 ? `Book your place · ${longDate(selling[0].date)}` : 'Book your place: pick a Wednesday', intro: 'Book here and we’ll email your tickets. Pick any Wednesday below.' }) : ''}

<section class="section om-how"><div class="wrap"><div class="head"><h2 class="chrome">How it works</h2></div>
  <ul class="om-steps">
    <li><b>Put your name down</b> with Pat when you arrive. He calls everyone up in turn.</li>
    <li><b>Bring what you play.</b> Singers, songwriters, poets, duos and bands are all welcome. There's a PA and mics.</li>
    <li><b>It's free.</b> RSVP for the guest list so we know you're coming. Drinks from the TAM bar keep the music going.</li>
    <li><b>Wheelchair friendly.</b> If you have specific access needs, get in touch with TAM before you come.</li>
  </ul>
</div></section>

<section class="section om-host" id="host"><div class="wrap">
  <div class="label">Your host</div>
  <h2 class="chrome">Dr. Pat Hinds</h2>
  <p>Pat plays the harp guitar. He has played the Royal Albert Hall, his videos have millions of views, and every second and fourth Wednesday he hands TAM's stage to you.</p>
  <p><a class="btn ghost" href="${FNL}/pat" target="_blank" rel="noopener">Watch Pat play ↗</a> <a class="btn ghost" href="https://pathinds.com/" target="_blank" rel="noopener">pathinds.com ↗</a></p>
  <p class="muted">Ready for a full set? The best acts from the open nights get a <a href="/sunday-showcases">Sunday Showcase</a>.</p>
</div></section>

<section class="section om-coming" id="coming-up"><div class="wrap"><div class="head"><h2 class="chrome">Coming up</h2><p class="muted">Every second and fourth Wednesday. Free: RSVP for the guest list.</p></div>
  ${nights.length ? html`<ul class="om-dates">${nights.map((n, i) => html`<li class="${i === 0 ? 'next' : ''}">
    <span class="om-when"><b>${longDate(n.date)}</b> · from ${clock(n.doors || n.time || '18:45')}</span>
    ${bookHere(n) ? html`<a class="btn small${i === 0 ? ' hot' : ' ghost'}" href="#book" data-night="${n.slug}" data-pick-night>Book ↓</a>` : rsvpFor(n.date) ? html`<a class="btn small${i === 0 ? ' hot' : ' ghost'}" href="${rsvpFor(n.date)}" target="_blank" rel="noopener">RSVP ↗</a>` : html`<span class="muted">RSVP opens soon</span>`}
  </li>`)}</ul>` : html`<p>New dates are on their way. The open mic runs every second and fourth Wednesday.</p>`}
</div></section>`,
  });
}

export function routes(r, ctx) {
  r.get(PATH, (req, res) => respond(res, page(ctx)));
  r.get('/openmic', (req, res) => redirect(res, PATH, 301));
  r.get('/open-mic-wednesdays', (req, res) => redirect(res, PATH, 301));
}
