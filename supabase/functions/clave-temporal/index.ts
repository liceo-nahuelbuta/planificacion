// Copia de referencia de la Edge Function desplegada en Supabase (clave-temporal, verify_jwt = true).
// Clave temporal: solo un usuario UTP puede asignar una contraseña temporal a otra cuenta.
// La cuenta queda marcada (user_metadata.cambiar_clave) para que cambie la clave al ingresar.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGEN = "https://liceo-nahuelbuta.github.io";
const cors = {
  "Access-Control-Allow-Origin": ORIGEN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

function generarClave(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint32Array(8));
  return Array.from(r, (n) => abc[n % abc.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: quien, error: e1 } = await admin.auth.getUser(jwt);
    if (e1 || !quien?.user) return json({ error: "Sesión no válida" }, 401);
    const { data: perfil } = await admin.from("perfiles").select("rol").eq("id", quien.user.id).single();
    if (perfil?.rol !== "utp") return json({ error: "Solo UTP puede asignar claves temporales" }, 403);
    const { id } = await req.json().catch(() => ({}));
    if (!id || typeof id !== "string") return json({ error: "Falta la cuenta" }, 400);
    if (id === quien.user.id) return json({ error: "Para tu propia cuenta usa el cambio de contraseña normal" }, 400);
    const { data: obj, error: e2 } = await admin.auth.admin.getUserById(id);
    if (e2 || !obj?.user) return json({ error: "Cuenta no encontrada" }, 404);
    const clave = generarClave();
    const { error: e3 } = await admin.auth.admin.updateUserById(id, { password: clave, user_metadata: { ...(obj.user.user_metadata || {}), cambiar_clave: true } });
    if (e3) return json({ error: e3.message }, 500);
    return json({ clave });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
