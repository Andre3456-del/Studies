// News feed, news pages and news posting
// Moved out of server.js unchanged. Everything it needs from the rest of the site is handed in below.
module.exports = function register(app, ctx) {
  const { ADSENSE_CLIENT, ADSENSE_FEED_SLOT, SPONSOR_PRICE_NGN, canSeeNewsItem, db, esc, feedAdCard, layout, linkify, newsReachFor, notify, timeAgo, upload } = ctx;
  const P = require('../lib/prices')(db);
  require('./news_social')(app, ctx); // likes, comments, saves (registered first so /news/saved is not read as a news id)
  const NA = require('../lib/news_actions');
  function newsFeedBody(req, home = false, limit = 0) {
    const all = db.prepare("SELECT n.*, u.name AS author, u.username AS author_un, u.avatar_mime AS author_av, u.title AS author_title, u.position_auto_role AS author_auto_role FROM news n LEFT JOIN users u ON u.id = n.author_id WHERE n.status='approved' ORDER BY n.id DESC").all();
    const items = all.filter(n => canSeeNewsItem(n, req.user)).slice(0, limit || undefined);
    const newsImg = n => n.image_data ? `<img class="news-img" src="/news-image/${n.id}" alt="">` : n.image_url ? `<img class="news-img" src="${esc(n.image_url)}" alt="">` : '<div class="news-img"></div>';
    const st = NA.stats(db, items.map(n => n.id), req.user ? req.user.id : 0);
    const xav = n => n.author_id && n.author ? ctx.avatarOr({ id: n.author_id, avatar_mime: n.author_av, name: n.author }, 46) : '<img class="av" src="/icon-192.png?v=2" alt="" style="width:46px;height:46px;border-radius:50%">';
    const cardList = items.map(n => `<div class="news-post xp"><div class="xa">${xav(n)}</div><div class="xb"><a class="news-card" href="/news/${n.id}"><div class="xh"><b>${ctx.byline(n)}</b>${n.author_un ? `<span class="mut">@${esc(n.author_un)}</span>` : ''}<span class="mut">&middot; ${timeAgo(n.created_at)}</span></div><h3>${esc(n.title)}</h3><p class="news-snip">${esc(n.body)}</p>${newsImg(n)}</a>${NA.bar(n.id, st[n.id])}</div></div>`);
    const cards = cardList.join('') + NA.script(!!req.user);
    const empty = '<p class="mut">No news yet. Check back soon.</p>';
    if (home) {
      // The public home page: anyone may advertise here, no account needed; live sponsored posts show first.
      const advertise = limit ? '' : `<p style="margin:0 0 14px"><a class="btn" href="/sponsor" style="display:block;text-align:center">Advertise your product &middot; ₦${P.sponsor().toLocaleString()}/month</a></p>`;
      const feed = ADSENSE_FEED_SLOT && !ctx.inApp(req) && cardList.length ? cardList.flatMap((c, i) => (limit ? i === 2 : i === 0 || i % 4 === 3) ? [c, feedAdCard()] : [c]).join('') : (cards || empty);
      return advertise + require('../lib/sponsor_cards')({ db, esc, linkify, user: req.user }) + feed;
    }
    // News section only (not the home page): the sponsor-ad script, any active paid promotional posts, and the
    // link to buy one.
    const adScript = ctx.inApp(req) ? '' : `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>`;
    const sponsorCards = require('../lib/sponsor_cards')({ db, esc, linkify, user: req.user });
    const submitForm = req.user
      ? `<details class="card composer" style="margin-bottom:16px"><summary>${req.user.avatar_mime ? `<img src="/avatar/${req.user.id}" class="drawer-av-img" alt="">` : `<span class="avatar">${esc((req.user.name || '?').trim().charAt(0).toUpperCase())}</span>`}<span class="cpill">What's happening?</span><span class="cgo">&#9998;</span></summary><form method="post" action="/news" enctype="multipart/form-data" style="margin-top:10px"><input name="title" placeholder="Headline" required maxlength="140"><input type="file" name="image" accept="image/*" style="padding:9px 0"><textarea name="body" placeholder="What's happening?" required maxlength="2000000" style="width:100%;min-height:70px;font:inherit;padding:11px 13px;margin:6px 0;color:var(--fg);background:rgba(8,10,22,.65);border:1px solid var(--line);border-radius:10px"></textarea><button>Submit for review</button></form></details>`
      : '<p class="mut"><a href="/login?next=/news">Log in</a> to share something.</p>';
    const approverQueue = req.user ? (() => {
      const waiting = db.prepare("SELECT n.*, u.name AS author FROM news n JOIN users u ON u.id=n.author_id WHERE n.status='pending_approver' AND n.approver_id=?").all(req.user.id);
      if (!waiting.length) return '';
      return `<h3>Waiting for your approval (${waiting.length})</h3>${waiting.map(n => `<div class="card"><b>${esc(n.author)}</b> wrote: <b>${esc(n.title)}</b><p class="mut">${esc(n.body.slice(0, 200))}${n.body.length > 200 ? '…' : ''}</p><div class="row" style="gap:6px"><form method="post" action="/news/${n.id}/approver-approve"><button>Approve</button></form><form method="post" action="/news/${n.id}/approver-reject"><button class="link">Reject</button></form></div></div>`).join('')}`;
    })() : '';
    const savedLink = req.user ? '<div class="chat-tools"><a class="ct" href="/news/saved" aria-label="Saved posts"><svg class="ic" viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg></a></div>' : '';
    const sponsorLink = savedLink + `<p class="adbar"><a href="/sponsor">&#128226; Advertise here &middot; ₦${P.sponsor().toLocaleString()}/month &rarr;</a></p>`;
    return `${adScript}<h1>News</h1>${req.query.msg ? `<p class="mut">${esc(req.query.msg)}</p>` : ''}${approverQueue}${submitForm}${sponsorLink}${sponsorCards}${cards || empty}`;
  }
  app.get('/news', (req, res) => res.send(layout('News', newsFeedBody(req), req.user)));
  app.get('/news-image/:id', (req, res) => {
    const row = db.prepare('SELECT image_data, image_mime FROM news WHERE id=?').get(req.params.id);
    if (!row || !row.image_data) return res.sendStatus(404);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', row.image_mime || 'application/octet-stream');
    res.send(Buffer.from(row.image_data));
  });
  // The bigger, tap-through view of one news item: full picture, and the text exactly as it was
  // typed or pasted -- real line breaks kept (via the .news-full CSS rule), nothing squashed together.
  app.get('/news/:id', (req, res) => {
    const n = db.prepare("SELECT n.*, u.id AS author_uid, u.name AS author, u.title AS author_title, u.position_auto_role AS author_auto_role, u.avatar_mime FROM news n LEFT JOIN users u ON u.id = n.author_id WHERE n.id=? AND n.status='approved'").get(req.params.id);
    if (!n || !canSeeNewsItem(n, req.user)) return res.status(404).send(layout('Not found', '<h2>News item not found</h2><p><a href="/news">Back to News</a></p>', req.user));
    const img = n.image_data ? `<img src="/news-image/${n.id}" style="width:100%;border-radius:14px;margin-bottom:16px">` : n.image_url ? `<img src="${esc(n.image_url)}" style="width:100%;border-radius:14px;margin-bottom:16px">` : '';
    const who = n.author_uid ? ctx.avatarOr({ id: n.author_uid, name: n.author, avatar_mime: n.avatar_mime }, 40) : '';
    const nameHtml = n.author_uid && req.user ? `<a href="/u/${n.author_uid}"><b>${esc(n.author)}</b></a>` : `<b>${esc(n.author || 'Studies Hub')}</b>`;
    const posted = `<div class="row" style="justify-content:flex-start;gap:10px;margin-top:16px">${who}<div>${nameHtml}${n.author_title ? `<span class="role-tag">${esc(n.author_title)}</span>` : ''}${ctx.verifiedBadge(n.author_auto_role)}<br><span class="mut" style="font-size:12px">${timeAgo(n.created_at)} ago</span></div></div>`;
    // AdSense runs on the website only, never inside the Studies Hub app, and only on articles with real text.
    const showAds = !ctx.inApp(req) && !req.query.embed && String(n.body || '').length >= 300;
    const slot = String(process.env.ADSENSE_NEWS_SLOT || '6102743330').replace(/[^0-9]/g, '');
    const unit = () => showAds && slot ? `<div class="ad-card" style="margin:18px 0;text-align:center;overflow:hidden"><div class="ad-label">Advertisement</div><ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${slot}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>` : '';
    const text = linkify(n.body);
    let bodyHtml = `<p class="news-full">${text}</p>`;
    if (showAds && slot && String(n.body).length > 1200) {
      // one ad in the middle of a long article, at the blank line nearest the middle
      const raw = String(n.body), mid = raw.length / 2; let cut = -1, best = 1e9;
      for (let i = raw.indexOf('\n\n'); i !== -1; i = raw.indexOf('\n\n', i + 2)) if (Math.abs(i - mid) < best) { best = Math.abs(i - mid); cut = i; }
      if (cut > 300 && cut < raw.length - 300) bodyHtml = `<p class="news-full">${linkify(raw.slice(0, cut))}</p>${unit()}<p class="news-full">${linkify(raw.slice(cut).replace(/^\s+/, ''))}</p>`;
    }
    const more = db.prepare("SELECT n.* FROM news n WHERE n.status='approved' AND n.id<>? ORDER BY n.created_at DESC LIMIT 12").all(n.id).filter(m => canSeeNewsItem(m, req.user)).slice(0, 4);
    const moreHtml = more.length ? `<h3 style="margin:22px 0 8px">More news</h3>${more.map(m => `<a class="card" href="/news/${m.id}" style="display:block;margin-bottom:8px;color:inherit;text-decoration:none"><b>${esc(m.title)}</b><div class="mut" style="font-size:13px;margin-top:4px">${timeAgo(m.created_at)} ago</div></a>`).join('')}` : '';
    res.send(layout(n.title, `<p class="mut" style="margin:0 0 12px"><a href="/news">&larr; Back to News</a></p><div class="card">${img}<h1 style="margin-top:0">${esc(n.title)}</h1>${bodyHtml}${posted}</div>${unit()}${moreHtml}`, req.user, showAds ? { headExtra: `<meta name="google-adsense-account" content="${ADSENSE_CLIENT}"><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>`, description: String(n.body).replace(/\s+/g, ' ').slice(0, 155) } : { description: String(n.body).replace(/\s+/g, ' ').slice(0, 155) }));
  });
  app.post('/news', upload.single('image'), (req, res) => {
    if (!req.user) return res.redirect('/login?next=/news');
    const title = String(req.body.title || '').trim().slice(0, 140);
    const body = String(req.body.body || '').trim().slice(0, 2000000);
    if (!title || !body) return res.redirect('/news?msg=' + encodeURIComponent('Enter a headline and a summary.'));
    if (req.file && !/^image\//.test(req.file.mimetype)) return res.redirect('/news?msg=' + encodeURIComponent('That file is not an image.'));
    const reach = newsReachFor(req.user);
    const hasApprover = req.user.position_status === 'approved' && req.user.position_approver_id;
    const status = hasApprover ? 'pending_approver' : 'pending';
    db.prepare("INSERT INTO news(title,body,image_data,image_mime,author_id,status,scope_type,scope_department,scope_level,scope_faculty,approver_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(title, body, req.file ? req.file.buffer : null, req.file ? req.file.mimetype : null, req.user.id, status, reach.scope_type, reach.scope_department, reach.scope_level, reach.scope_faculty, hasApprover ? req.user.position_approver_id : null);
    if (hasApprover) notify([req.user.position_approver_id], { title: 'News to review', body: `${req.user.name}: ${title}`, url: '/news', tag: 'news-review' });
    else notify(db.prepare("SELECT id FROM users WHERE role IN ('admin','news')").all().map(r => r.id), { title: 'News to review', body: `${req.user.name}: ${title}`, url: '/admin#pending-news', tag: 'news-review' });
    res.redirect('/news?msg=' + encodeURIComponent("Thanks -- we'll review it shortly."));
  });
  return { newsFeedBody };
};
