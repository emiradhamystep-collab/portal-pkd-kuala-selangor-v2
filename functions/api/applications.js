const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (v, max = 200) => String(v ?? "").trim().slice(0, max);

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type"
  }});
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Pangkalan data belum dikonfigurasikan." }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Format permohonan tidak sah." }, 400); }

  const applicant_name = clean(body.name, 120);
  const email = clean(body.email, 160).toLowerCase();
  const phone = clean(body.phone, 30);
  const application_type = clean(body.type, 100);
  const subject = clean(body.subject, 1000);

  if (!applicant_name || !email || !phone || !application_type || !subject)
    return json({ error: "Sila lengkapkan semua ruangan wajib." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return json({ error: "Alamat emel tidak sah." }, 400);
  if (applicant_name.length < 2 || subject.length < 5)
    return json({ error: "Maklumat permohonan terlalu ringkas." }, 400);

  const year = new Date().getFullYear();
  try {
    const seq = await env.DB.prepare(
      "INSERT INTO reference_counters(year,last_number) VALUES(?,1) ON CONFLICT(year) DO UPDATE SET last_number=last_number+1 RETURNING last_number"
    ).bind(year).first();
    const reference_no = `PKD-${year}-${String(seq.last_number).padStart(4, "0")}`;
    const application_date = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO applications(reference_no,application_date,applicant_name,email,phone,application_type,subject) VALUES(?,?,?,?,?,?,?)"
    ).bind(reference_no, application_date, applicant_name, email, phone, application_type, subject).run();
    return json({ ok: true, reference_no, message: "Permohonan diterima. Simpan nombor rujukan ini untuk semakan." }, 201);
  } catch (e) {
    return json({ error: "Permohonan tidak dapat disimpan. Sila cuba lagi." }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: "Pangkalan data belum dikonfigurasikan." }, 503);
  const url = new URL(request.url);
  const reference_no = clean(url.searchParams.get("ref"), 30).toUpperCase();
  const email = clean(url.searchParams.get("email"), 160).toLowerCase();
  if (!/^PKD-\d{4}-\d{4,}$/.test(reference_no) || !email)
    return json({ error: "Masukkan nombor rujukan dan emel yang digunakan semasa permohonan." }, 400);

  const row = await env.DB.prepare(
    "SELECT reference_no,application_date,application_type,status,decision_date,admin_note FROM applications WHERE reference_no=? AND email=?"
  ).bind(reference_no, email).first();
  if (!row) return json({ error: "Rekod tidak ditemui. Semak nombor rujukan dan emel." }, 404);
  return json({ application: row });
}
