// Copia de referencia de la Edge Function desplegada en Supabase (eliminar-usuario, verify_jwt = true).
// Eliminar usuario: solo un usuario UTP puede eliminar definitivamente otra cuenta,
// junto con sus planificaciones (normales y PACI). El perfil se borra en cascada con la cuenta.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGEN = "https://liceo-nahuelbuta.github.io";
const cors = {
  "Access-Control-Allow-Origin": ORIGEN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: quien, error: e1 } = await admin.auth.getUser(jwt);
    if (e1 || !quien?.user) return json({ error: "Sesión no válida" }, 401);
    const { data: perfil } = await admin.from("perfiles").select("rol").eq("id", quien.user.id).single();
    if (perfil?.rol !== "utp") return json({ error: "Solo UTP puede eliminar cuentas" }, 403);
    const { id } = await req.json().catch(() => ({}));
    if (!id || typeof id !== "string") return json({ error: "Falta la cuenta" }, 400);
    if (id === quien.user.id) return json({ error: "No puedes eliminar tu propia cuenta" }, 400);
    const { data: obj, error: e2 } = await admin.auth.admin.getUserById(id);
    if (e2 || !obj?.user) return json({ error: "Cuenta no encontrada" }, 404);
    // quitar referencias y datos propios antes de borrar la cuenta
    const pasos = [
      admin.from("planificaciones_paci").update({ pie_por: null }).eq("pie_por", id),
      admin.from("planificaciones_paci").update({ retro_por: null }).eq("retro_por", id),
    ];
    for (const p of pasos) { const { error } = await p; if (error) return json({ error: error.message }, 500); }
    const { count: nPaci, error: e4 } = await admin.from("planificaciones_paci").delete({ count: "exact" }).eq("docente_id", id);
    if (e4) return json({ error: e4.message }, 500);
    const { count: nPlan, error: e5 } = await admin.from("planificaciones").delete({ count: "exact" }).eq("docente_id", id);
    if (e5) return json({ error: e5.message }, 500);
    const { error: e6 } = await admin.auth.admin.deleteUser(id);
    if (e6) return json({ error: e6.message }, 500);
    return json({ ok: true, planificaciones: nPlan ?? 0, paci: nPaci ?? 0 });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
