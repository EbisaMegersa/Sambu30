// ============================================================
// Iqqille Maatiyaa — Cloudflare Worker API (data on Cloudflare D1)
// Endpoints:
//   GET    /api/state?year=&month=   -> members + payments + stats (public)
//   POST   /api/verify               -> check admin password (header X-Admin-Password)
//   POST   /api/members              -> add member (admin)
//   POST   /api/payments             -> add/update monthly payment (admin)
//   DELETE /api/payments/:id         -> delete payment (admin)
// Secrets (set with: wrangler secret put ADMIN_PASSWORD):
//   ADMIN_PASSWORD  - password the admin types in the website
//   CORS_ORIGIN     - optional, e.g. "https://your-site.vercel.app" (default "*")
// ============================================================

const json = (data, status, cors) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": env.CORS_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Password",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const url = new URL(request.url);
    const isAdmin = request.headers.get("X-Admin-Password") === env.ADMIN_PASSWORD;

    try {
      // ---- public: full state for one month ----
      if (url.pathname === "/api/state" && request.method === "GET") {
        const year = parseInt(url.searchParams.get("year"), 10);
        const month = parseInt(url.searchParams.get("month"), 10);
        if (!year || !month || month < 1 || month > 13) return json({ error: "Waggaa fi ji'a sirrii gaafadhu" }, 400, cors);

        const members = await env.DB.prepare(`
          SELECT m.id, m.name,
                 COUNT(p.id) AS times_paid,
                 COALESCE(SUM(p.amount), 0) AS total_paid
          FROM members m LEFT JOIN payments p ON p.member_id = m.id
          GROUP BY m.id ORDER BY m.name COLLATE NOCASE`).all();

        const payments = await env.DB.prepare(`
          SELECT p.id, p.member_id, m.name, p.eth_year, p.eth_month, p.eth_day, p.amount
          FROM payments p JOIN members m ON m.id = p.member_id
          WHERE p.eth_year = ?1 AND p.eth_month = ?2
          ORDER BY p.eth_day, m.name COLLATE NOCASE`).bind(year, month).all();

        const stats = await env.DB.prepare(`
          SELECT
            (SELECT COUNT(*) FROM members) AS member_count,
            (SELECT COUNT(DISTINCT member_id) FROM payments WHERE eth_year = ?1 AND eth_month = ?2) AS paid_count,
            (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE eth_year = ?1 AND eth_month = ?2) AS month_total,
            (SELECT COALESCE(SUM(amount), 0) FROM payments) AS grand_total
          `).bind(year, month).first();

        return json({ members: members.results, payments: payments.results, stats }, 200, cors);
      }

      // ---- admin: verify password ----
      if (url.pathname === "/api/verify" && request.method === "POST") {
        return json({ ok: isAdmin }, isAdmin ? 200 : 401, cors);
      }

      // ---- admin: add member (once) ----
      if (url.pathname === "/api/members" && request.method === "POST") {
        if (!isAdmin) return json({ error: "Hin eyyamame (admin qofa)" }, 401, cors);
        const body = await request.json().catch(() => ({}));
        const name = String(body.name || "").trim();
        if (!name) return json({ error: "Maqaa barbaachisa" }, 400, cors);
        if (name.length > 80) return json({ error: "Maqaan dheeraa dha" }, 400, cors);
        await env.DB.prepare(
          "INSERT INTO members (name) VALUES (?1)"
        ).bind(name).run();
        return json({ ok: true }, 200, cors);
      }

      // ---- admin: record / update a monthly payment ----
      if (url.pathname === "/api/payments" && request.method === "POST") {
        if (!isAdmin) return json({ error: "Hin eyyamame (admin qofa)" }, 401, cors);
        const b = await request.json().catch(() => ({}));
        const member_id = parseInt(b.member_id, 10);
        const eth_year = parseInt(b.eth_year, 10);
        const eth_month = parseInt(b.eth_month, 10);
        const eth_day = parseInt(b.eth_day, 10);
        const amount = Number(b.amount);
        if (!member_id) return json({ error: "Maatiyaa filami" }, 400, cors);
        if (!eth_year || !eth_month || eth_month < 1 || eth_month > 13) return json({ error: "Ji'a/waggaa dogoggora" }, 400, cors);
        if (!(eth_day >= 1 && eth_day <= 30)) return json({ error: "Guyyaan 1–30 qofa" }, 400, cors);
        if (!(amount > 0)) return json({ error: "Baay'ina sirrii galchi" }, 400, cors);

        // one payment per member per month: re-saving the same month updates it
        await env.DB.prepare(`
          INSERT INTO payments (member_id, eth_year, eth_month, eth_day, amount)
          VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT(member_id, eth_year, eth_month)
          DO UPDATE SET eth_day = excluded.eth_day, amount = excluded.amount`)
          .bind(member_id, eth_year, eth_month, eth_day, amount).run();
        return json({ ok: true }, 200, cors);
      }

      // ---- admin: delete a payment ----
      const delMatch = url.pathname.match(/^\/api\/payments\/(\d+)$/);
      if (delMatch && request.method === "DELETE") {
        if (!isAdmin) return json({ error: "Hin eyyamame (admin qofa)" }, 401, cors);
        await env.DB.prepare("DELETE FROM payments WHERE id = ?1").bind(parseInt(delMatch[1], 10)).run();
        return json({ ok: true }, 200, cors);
      }

      return json({ error: "Hin argamne (404)" }, 404, cors);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500, cors);
    }
  },
};
