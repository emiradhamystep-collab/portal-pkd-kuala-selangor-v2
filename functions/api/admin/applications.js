const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (v, max = 1000) => String(v ?? "").trim().slice(0, max);

function authorized(request, env) {
  const email = request.headers.get("Cf-Access-Authenticated-User-Email") || "";
  const allowed = (env.ADMIN_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  return email && allowed.includes(email.toLowerCase()) ? email : null;
}

export async function onRequest({ request, env }) {
  const admin = authorized(request, env);
  if (!admin) return json({ error: "Akses admin diperlukan." }, 401);
  if (!env.DB) return json({ error: "Pangkalan data belum dikonfigurasikan." }, 503);

  if (request.method === "GET") {
    const url = new URL(request.url);
    const status = clean(url.searchParams.get("status"), 30);
    const q = clean(url.searchParams.get("q"), 100);
    let sql = "SELECT reference_no,application_date,applicant_name,email,phone,application_type,subject,status,decision_date,admin_note,updated_by,updated_at FROM applications";
    const clauses = [], args = [];
    if (["Dalam Proses","Lulus","Gagal"].includes(status)) { clauses.push("status=?"); args.push(status); }
    if (q) { clauses.push("(reference_no LIKE ? OR applicant_name LIKE ? OR email LIKE ?)"); args.push(`%${q}%`,`%${q}%`,`%${q}%`); }
    if (clauses.length) sql += " WHERE " + clauses.join(" AND ");
    sql += " ORDER BY created_at DESC LIMIT 300";
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    const stats = await env.DB.prepare("SELECT COUNT(*) total, SUM(status='Dalam Proses') pending, SUM(status='Lulus') approved, SUM(status='Gagal') rejected FROM applications").first();
    return json({ applications: results, stats });
  }

  if (request.method === "PATCH") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Data tidak sah." }, 400); }
    const ref = clean(body.reference_no, 30).toUpperCase();
    const status = clean(body.status, 30);
    const note = clean(body.admin_note, 2000);
    const decision_date = status === "Dalam Proses" ? null : (clean(body.decision_date, 30) || new Date().toISOString().slice(0,10));
    if (!/^PKD-\d{4}-\d{4,}$/.test(ref) || !["Dalam Proses","Lulus","Gagal"].includes(status))
      return json({ error: "Rujukan atau status tidak sah." }, 400);
    const result = await env.DB.prepare(
      "UPDATE applications SET status=?,decision_date=?,admin_note=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE reference_no=?"
    ).bind(status, decision_date, note, admin, ref).run();
    if (!result.meta.changes) return json({ error: "Rekod tidak ditemui." }, 404);
    return json({ ok: true });
  }
  return json({ error: "Kaedah tidak dibenarkan." }, 405);
}
