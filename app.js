/* Plataforma de Planificación por Unidades 2027
   Liceo Polivalente Nahuelbuta de Contulmo
   Backend: Supabase (auth + Postgres con RLS). */
{
const SUPABASE_URL = "https://qexwwkpikbyarhkeoiej.supabase.co";
const SUPABASE_KEY = "sb_publishable_G5mSSU5lo825Oy8w2pwfoA_IZ9GVppX";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const NIVELES = [["7-basico","7° básico"],["8-basico","8° básico"],["1-medio","1° medio"],["2-medio","2° medio"],["3-medio","3° medio"],["4-medio","4° medio"]];
const nombresNivel = {};
// niveles cargados solo como referencia para la Unidad 0 (nivelación); no se planifican
const SOLO_NIVELACION = { "6-basico": "6° básico", "efs-1": "EF y Salud 1 (3°-4° medio)", "efs-2": "EF y Salud 2 (3°-4° medio)" };
const ORDEN = ["6-basico", ...NIVELES.map(n => n[0]), "efs-1", "efs-2"];
// asignaturas que el liceo dicta en niveles sin programa propio cargado: usan los OA de otros niveles
// cada fuente: { n: nivel, a?: asignatura (por defecto la misma), eje?: solo OA de ese eje }
const CN_7_2M = eje => ["7-basico", "8-basico", "1-medio", "2-medio"].map(n => ({ a: "ciencias-naturales", n, eje }));
const EF_3_4M = ["efs-1", "efs-2", "7-basico", "8-basico", "1-medio", "2-medio"].map(n => ({ n }));
const PRESTADOS = {
  "educacion-fisica-salud": { "3-medio": EF_3_4M, "4-medio": EF_3_4M },
  "fisica": { "3-medio": CN_7_2M("Física") },
  "quimica": { "4-medio": [...CN_7_2M("Química"), { n: "3-medio" }] }
};
const PRESTADO_TXT = {
  "educacion-fisica-salud": "los OA de Educación Física y Salud 1 y 2 (plan común electivo) y de 7° básico a 2° medio",
  "fisica": "los OA del eje Física de Ciencias Naturales de 7° básico a 2° medio",
  "quimica": "los OA del eje Química de Ciencias Naturales de 7° básico a 2° medio y los de Química 3° medio (electivo)"
};
const prestado = (a, n) => PRESTADOS[a]?.[n]?.map(x => ({ a, ...x })) || null;
const nivelNombre = s => SOLO_NIVELACION[s] || (NIVELES.find(n => n[0] === s) || [s, nombresNivel[s] || s])[1];
const LETRAS = ["A","B","C","D","E"];
const SEMESTRES = ["Primer Semestre","Segundo Semestre","Anual"];
const HAB_DEF = "Identificar, comprender, aplicar, analizar, evaluar y crear.";
const DUA_DEF = "Trabajo colaborativo docente–PIE mediante soportes variados y modelamiento; flexibilidad en productos, apoyos y tiempos; contextualización, codocencia, retroalimentación oportuna y PACI según necesidad.";
const PROPOSITO = "organizar la cobertura curricular de la unidad de manera práctica y flexible, explicitando la relación entre los Objetivos de Aprendizaje, los indicadores de evaluación seleccionados y ajustados por el docente, los propósitos breves por bloque de clase y el tiempo pedagógico asignado para facilitar el seguimiento técnico-pedagógico.";

const $app = document.getElementById("app");
const $modal = document.getElementById("modal");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const corto = c => String(c || "").replace(/^[A-Z0-9]+\s+/, "");   // "MA1M OA 03" -> "OA 03"
const sumaHoras = filas => filas.reduce((s, f) => s + (parseFloat(f.horas) || 0), 0);

let yo = null;          // perfil
let pestaña = "mis";
let indice = null;      // [{asignatura, asignatura_slug, nivel_slug, total}]
const cacheCurr = {};   // clave -> [oa]

// ---------- utilidades de UI ----------
// talleres de libre elección (JEC): asignaturas creadas por el docente, sin programa; trabajan con objetivos propios
const esTaller = a => String(a || "").startsWith("taller-");
const slugTaller = n => "taller-" + n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/^taller-/, "");
function pedirTexto(titulo, ayuda) {
  return new Promise(res => {
    $modal.innerHTML = `<div class="card"><h2>${esc(titulo)}</h2><p class="muted">${esc(ayuda)}</p><input id="mTxt" maxlength="80"><div class="row" style="margin-top:10px"><button class="pri" id="mSi">Crear</button><button id="mNo">Cancelar</button></div></div>`;
    $modal.classList.remove("hidden");
    const t = document.getElementById("mTxt"); t.focus();
    const fin = v => { $modal.classList.add("hidden"); $modal.innerHTML = ""; res(v); };
    document.getElementById("mSi").onclick = () => { if (t.value.trim()) fin(t.value.trim()); else t.focus(); };
    t.onkeydown = e => { if (e.key === "Enter") document.getElementById("mSi").click(); };
    document.getElementById("mNo").onclick = () => fin(null);
  });
}
function confirmar(texto) {
  return new Promise(res => {
    $modal.innerHTML = `<div class="card"><p>${esc(texto)}</p><div class="row"><button class="pri" id="mSi">Sí</button><button id="mNo">Cancelar</button></div></div>`;
    $modal.classList.remove("hidden");
    const fin = v => { $modal.classList.add("hidden"); $modal.innerHTML = ""; res(v); };
    document.getElementById("mSi").onclick = () => fin(true);
    document.getElementById("mNo").onclick = () => fin(false);
  });
}
function cabecera() {
  document.getElementById("quien").textContent = yo ? `${yo.nombre} · ${ROLES[yo.rol] || "Docente"}` : "";
  document.getElementById("btnSalir").classList.toggle("hidden", !yo);
}
document.getElementById("btnSalir").onclick = async () => { await sb.auth.signOut(); yo = null; misNivel = undefined; cursoAbierto = null; docenteTodas = ""; buscaCurso = ""; seguirAbierto = null; seguirPor = "docente"; fechasCal = null; render(); };

// ---------- datos ----------
let debeCambiarClave = false;   // la cuenta ingresó con una clave temporal entregada por UTP
async function cargarPerfil() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { yo = null; return; }
  debeCambiarClave = !!session.user.user_metadata?.cambiar_clave;
  const { data } = await sb.from("perfiles").select("*").eq("id", session.user.id).single();
  yo = data || null;
}
async function cargarIndice() {
  if (indice) return indice;
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.from("curriculo_oa").select("asignatura,asignatura_slug,nivel,nivel_slug,tipo,eje").range(desde, desde + 999);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 1000) break;
  }
  const m = new Map();
  filas.forEach(r => {
    const k = r.asignatura_slug + "|" + r.nivel_slug;
    if (!m.has(k)) m.set(k, { asignatura: r.asignatura, asignatura_slug: r.asignatura_slug, nivel_slug: r.nivel_slug, total: 0, ejes: {} });
    if (r.tipo === "OA") { const e = m.get(k); e.total++; if (r.eje) e.ejes[r.eje] = (e.ejes[r.eje] || 0) + 1; }
    if (r.nivel) nombresNivel[r.nivel_slug] = r.nivel;
  });
  indice = [...m.values()].sort((a, b) => a.asignatura.localeCompare(b.asignatura));
  return indice;
}
async function curriculo(asig, niv) {
  const k = asig + "|" + niv;
  if (!cacheCurr[k]) {
    const { data, error } = await sb.from("curriculo_oa").select("*").eq("asignatura_slug", asig).eq("nivel_slug", niv).eq("tipo", "OA").order("numero");
    if (error) throw error;
    cacheCurr[k] = data;
  }
  return cacheCurr[k];
}
let cursosCache = null;
async function cargarCursos(forzar) {
  if (cursosCache && !forzar) return cursosCache;
  const { data, error } = await sb.from("cursos").select("*").order("orden").order("nombre");
  if (error) throw error;
  cursosCache = data; return data;
}
const cursosDe = niv => (cursosCache || []).filter(c => c.nivel_slug === niv || (niv === "3-4-medio" && (c.nivel_slug === "3-medio" || c.nivel_slug === "4-medio")));
const nombreCurso = c => (nivelNombre(c.nivel_slug) + " " + c.nombre).trim();
const cacheUni = {};
async function unidadesDe(asig, niv, forzar) {
  const k = asig + "|" + niv;
  if (!cacheUni[k] || forzar) {
    const { data, error } = await sb.from("unidades_programa").select("numero,titulo").eq("asignatura_slug", asig).eq("nivel_slug", niv).order("numero");
    if (error) throw error;
    cacheUni[k] = data.length ? data : [1, 2, 3, 4].map(n => ({ numero: n, titulo: "" }));
  }
  return cacheUni[k];
}
let plazos = null;   // {numero: "YYYY-MM-DD"}
async function cargarPlazos(forzar) {
  if (plazos && !forzar) return plazos;
  const { data, error } = await sb.from("plazos_unidad").select("*").order("numero");
  if (error) throw error;
  plazos = Object.fromEntries(data.map(r => [r.numero, r.fecha])); return plazos;
}
const hoyISO = () => new Date().toLocaleDateString("sv-SE");
const fechaCL = f => f ? new Date(f + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : "";
// estado de entrega de una unidad (p puede ser undefined si no existe planificación)
function estadoUnidad(p, n) {
  const lim = plazos?.[n], vencido = lim && hoyISO() > lim;
  if (p?.entregado_en) {
    const revisada = p.retro_en && new Date(p.retro_en) >= new Date(p.entregado_en);
    const tarde = lim && p.entregado_en.slice(0, 10) > lim ? " (fuera de plazo)" : "";
    if (revisada && p.retro_estado === "aprobada") return { txt: "Aprobada" + tarde, cls: "ok", k: "aprobada" };
    if (revisada && p.retro_estado === "observada") return { txt: "Con observaciones", cls: "warn", k: "observada" };
    return { txt: (p.retro_en ? "Reenviada" : "Enviada") + tarde, cls: "info", k: "enviada" };
  }
  if (vencido) return { txt: p ? "Atrasada (borrador)" : "Atrasada", cls: "warn", k: "atrasada" };
  return { txt: p ? "Borrador" : "Sin iniciar", cls: "", k: p ? "borrador" : "vacia" };
}
function descargarCSV(nombre, filas) {
  const csv = "\ufeff" + filas.map(r => r.map(c => { const t = String(c ?? ""); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(";")).join("\r\n");
  descargarArchivo(nombre, csv, "text/csv;charset=utf-8");
}
function descargarArchivo(nombre, contenido, tipo) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
}
async function listarPlanes(filtro) {
  let q = sb.from("planificaciones").select("id,docente_id,asignatura,asignatura_slug,nivel_slug,curso_id,curso,semestre,unidad_n,unidad_titulo,filas,actualizado,entregado_en,retro_estado,retro_en,perfiles!planificaciones_docente_id_fkey(nombre)");
  if (filtro?.docente) q = q.eq("docente_id", filtro.docente);
  const { data, error } = await q.order("curso").order("asignatura").order("unidad_n");
  if (error) throw error;
  await ponerNombres(data);
  return data;
}

// ---------- ruteo ----------
let turnoRender = 0;
async function render(vista, arg) {
  const turno = ++turnoRender;
  cabecera();
  try {
    if (!yo) return vLogin();
    if (debeCambiarClave) return vNuevaClave(true);
    if (!yo.aprobado && yo.rol !== "utp") return vPendiente();
    if (vista !== "editar") colaRevision = null;
    if (vista === "editar") return await vEditor(arg);
    if (vista === "paci") return await vPaci(arg);
    const dif = esDif();
    if (dif && !["todas", "paci", "calendario"].includes(pestaña)) pestaña = "todas";
    if (!dif && yo.rol !== "utp" && !["mis", "calendario"].includes(pestaña)) pestaña = "mis";
    const tabCal = `<button data-tab="calendario" class="${pestaña === "calendario" ? "act" : ""}">Calendario</button>`;
    $app.innerHTML = `<nav class="tabs">
      ${dif ? "" : `<button data-tab="mis" class="${pestaña === "mis" ? "act" : ""}">Mis planificaciones</button>`}
      ${dif ? "" : tabCal}
      ${dif ? `<button data-tab="todas" class="${pestaña === "todas" ? "act" : ""}">Todas las planificaciones</button>
      <button data-tab="paci" class="${pestaña === "paci" ? "act" : ""}">Estudiantes PACI</button>
      ${tabCal}` : ""}
      ${yo.rol === "utp" ? `<button data-tab="todas" class="${pestaña === "todas" ? "act" : ""}">Todas las planificaciones</button>
      <button data-tab="paci" class="${pestaña === "paci" ? "act" : ""}">Estudiantes PACI</button>
      <button data-tab="seguimiento" class="${pestaña === "seguimiento" ? "act" : ""}">Seguimiento</button>
      <button data-tab="cobertura" class="${pestaña === "cobertura" ? "act" : ""}">Cobertura curricular</button>
      <button data-tab="docentes" class="${pestaña === "docentes" ? "act" : ""}">Docentes</button>
      <button data-tab="cursos" class="${pestaña === "cursos" ? "act" : ""}">Cursos</button>
      <button data-tab="curriculo" class="${pestaña === "curriculo" ? "act" : ""}">Currículo</button>` : ""}
    </nav><div id="vista"><p class="muted">Cargando…</p></div>`;
    document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { pestaña = b.dataset.tab; cursoAbierto = null; seguirAbierto = null; render(); });
    const v = document.getElementById("vista");
    if (pestaña === "mis") await vMis(v);
    else if (pestaña === "todas") await vTodas(v);
    else if (pestaña === "paci") await vPaciLista(v);
    else if (pestaña === "seguimiento") await vSeguimiento(v);
    else if (pestaña === "cobertura") await vCobertura(v);
    else if (pestaña === "docentes") await vDocentes(v);
    else if (pestaña === "calendario") await vCalendario(v);
    else if (pestaña === "cursos") await vCursos(v);
    else if (pestaña === "curriculo") await vCurriculo(v);
  } catch (e) {
    if (turno !== turnoRender) return;
    console.error(e);
    $app.innerHTML = `<div class="card"><p class="error">Ocurrió un error: ${esc(e.message || e)}</p><button id="reint">Reintentar</button></div>`;
    document.getElementById("reint").onclick = () => render(vista, arg);
  }
}

// ---------- ingreso / registro ----------
// campo de contraseña con botón para verla; siempre parte oculta
const ICO_OJO = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3.2"/><path class="raya" d="M4 3l16 18"/></svg>`;
const campoClave = (id, attrs) => `<div class="clave"><input id="${id}" type="password" ${attrs} required autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="ojo" data-ojo="${id}" aria-label="Ver contraseña">${ICO_OJO}<span>Ver</span></button><div class="mayus" role="status"></div></div>`;
function mostrarClave(b, ver) {
  const i = document.getElementById(b.dataset.ojo), a = i.selectionStart, z = i.selectionEnd;
  i.type = ver ? "text" : "password";
  if (document.activeElement === i) i.setSelectionRange(a, z);
  b.classList.toggle("viendo", ver);
  b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Ver contraseña");
  b.querySelector("span").textContent = ver ? "Ocultar" : "Ver";
}
// aviso de Bloq Mayús en la contraseña que se está escribiendo; los teclados de celular no informan ese estado
let mayus = false, campoMayus = null;
function avisarMayus() {
  document.querySelectorAll(".mayus").forEach(d => {
    const t = mayus && d.parentElement.contains(campoMayus) ? "⇪ Mayúsculas activadas (tecla Bloq Mayús)" : "";
    if (d.textContent !== t) d.textContent = t;
  });
}
const leerMayus = e => { if (e.getModifierState) { mayus = e.getModifierState("CapsLock"); avisarMayus(); } };
document.addEventListener("keydown", leerMayus);
document.addEventListener("keyup", leerMayus);
document.addEventListener("mousedown", e => { if (e.target.matches?.(".clave input")) leerMayus(e); });
// solo cambia al pasar a otro campo: si se quitara al salir, el botón Ingresar se movería justo al presionarlo
document.addEventListener("focusin", e => { if (e.target.matches("input")) { campoMayus = e.target; avisarMayus(); } });
// el campo no pierde el foco: en el celular el teclado sigue abierto
document.addEventListener("mousedown", e => { if (e.target.closest?.(".ojo")) e.preventDefault(); });
document.addEventListener("click", e => { const b = e.target.closest?.(".ojo"); if (b) mostrarClave(b, !b.classList.contains("viendo")); });
// al enviar vuelve a ocultarse, para que el navegador no la guarde como texto común
document.addEventListener("submit", e => e.target.querySelectorAll(".ojo.viendo").forEach(b => mostrarClave(b, false)), true);
function vLogin() {
  $app.innerHTML = `
  <div class="centro">
  <div class="bienv"><img src="logo.png" alt=""><div><h1>Planificación por Unidades 2027</h1><div class="muted">Unidad Técnico-Pedagógica · Liceo Polivalente Nahuelbuta de Contulmo</div></div></div>
  <div class="grid g2">
   <form class="card" id="fIn"><h2>Ingresar</h2>
    <div class="grid"><div><label for="lc">Correo</label><input id="lc" type="email" autocomplete="username" required></div>
    <div><label for="lk">Contraseña</label>${campoClave("lk", 'autocomplete="current-password"')}</div>
    <div class="row"><button class="pri">Ingresar</button><button type="button" id="bOlvido">Olvidé mi contraseña</button></div>
    <div id="lerr" class="error"></div></div></form>
   <form class="card" id="fReg"><h2>Registro de docente</h2>
    <div class="grid"><div><label for="rn">Nombre completo</label><input id="rn" required></div>
    <div><label for="rc">Correo</label><input id="rc" type="email" autocomplete="email" required></div>
    <div><label for="ra">Asignatura(s) que imparte</label><input id="ra" placeholder="Ej: Matemática"></div>
    <div><label for="rk">Contraseña (mínimo 6 caracteres)</label>${campoClave("rk", 'autocomplete="new-password" minlength="6"')}</div>
    <div><button class="pri">Crear cuenta</button></div>
    <div id="rerr" class="error"></div></div></form>
  </div></div>`;
  const lerr = document.getElementById("lerr"), rerr = document.getElementById("rerr");
  document.getElementById("fIn").onsubmit = async e => {
    e.preventDefault(); lerr.className = "error"; lerr.textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: lc.value.trim(), password: lk.value });
    if (error) { lerr.textContent = /confirm/i.test(error.message) ? "Debes confirmar tu correo antes de ingresar (revisa tu bandeja)." : "Correo o contraseña incorrectos."; return; }
    await cargarPerfil(); render();
  };
  // recuperación sin correo: UTP entrega una clave temporal desde la pestaña Docentes
  document.getElementById("bOlvido").onclick = () => {
    lerr.className = "muted";
    lerr.textContent = "Pídele a la Unidad Técnico-Pedagógica una clave temporal. Ingresa con ella y la plataforma te pedirá crear una contraseña nueva.";
  };
  document.getElementById("fReg").onsubmit = async e => {
    e.preventDefault(); rerr.textContent = "";
    const { data, error } = await sb.auth.signUp({ email: rc.value.trim(), password: rk.value,
      options: { data: { nombre: rn.value.trim(), asignaturas: ra.value.trim() }, emailRedirectTo: location.origin + location.pathname } });
    if (error) { rerr.textContent = /registered|already/i.test(error.message) ? "Ese correo ya está registrado." : "No se pudo registrar: " + error.message; return; }
    if (!data.session) { rerr.textContent = "Cuenta creada. Revisa tu correo para confirmarla y luego ingresa."; return; }
    // la cuenta queda pendiente hasta que UTP la apruebe
    await cargarPerfil(); render();
  };
}
async function vNuevaClave(temporal) {
  $app.innerHTML = `<form class="card centro" id="fNc" style="max-width:440px"><h2>Nueva contraseña</h2>
    ${temporal ? `<p class="muted">Ingresaste con una clave temporal. Crea tu propia contraseña para continuar.</p>` : ""}
    <label for="nc">Contraseña nueva (mínimo 6 caracteres)</label>${campoClave("nc", 'autocomplete="new-password" minlength="6"')}
    <label for="nc2">Repite la contraseña</label>${campoClave("nc2", 'autocomplete="new-password" minlength="6"')}
    <p><button class="pri">Guardar</button></p><div id="ncerr" class="error"></div></form>`;
  document.getElementById("fNc").onsubmit = async e => {
    e.preventDefault();
    if (nc.value !== nc2.value) { ncerr.textContent = "Las contraseñas no coinciden."; return; }
    const { error } = await sb.auth.updateUser({ password: nc.value, data: { cambiar_clave: false } });
    if (error) { ncerr.textContent = /different|same/i.test(error.message) ? "La contraseña nueva debe ser distinta de la temporal." : error.message; return; }
    debeCambiarClave = false;
    await cargarPerfil(); render();
  };
}

function vPendiente() {
  $app.innerHTML = `<div class="card centro" style="max-width:560px"><h2>Cuenta pendiente de aprobación</h2>
    <p>Hola ${esc(yo.nombre)}. Tu cuenta fue creada y la Unidad Técnico-Pedagógica debe aprobarla antes de que puedas planificar.</p>
    <p class="muted">Cuando te avisen que fue aprobada, presiona el botón.</p>
    <button class="pri" id="bRev">Ya me aprobaron, revisar</button></div>`;
  document.getElementById("bRev").onclick = async () => { await cargarPerfil(); render(); };
}

// ---------- listas ----------
const enlazarAbrir = () => document.querySelectorAll("[data-abrir]").forEach(b => b.onclick = () => render("editar", b.dataset.abrir));

// nivel real de una planificación: el de su curso (hay programas comunes a 3° y 4° medio)
const nivelDePlan = p => (cursosCache || []).find(c => c.id === p.curso_id)?.nivel_slug || p.nivel_slug;
// nivel abierto en "Mis planificaciones": null = portada con un botón por nivel; undefined = recién ingresó, se usa el último que abrió
let misNivel;
// se recuerda por cuenta en este navegador (los computadores del liceo se comparten)
const claveNivel = () => "ultimoNivel:" + yo.id;
function leerNivel() { try { return localStorage.getItem(claveNivel()); } catch { return null; } }
function abrirNivel(k) { misNivel = k; try { localStorage.setItem(claveNivel(), k); } catch { /* sin almacenamiento: no se recuerda */ } }
async function vMis(v) {
  const [mis, paci] = await Promise.all([listarPlanes({ docente: yo.id }), planesPaci({ docente_id: yo.id }), cargarPlazos(), cargarCursos()]);
  const pos = k => (ORDEN.indexOf(k) + 1) || 99;
  const niveles = [...new Set([...mis, ...paci].map(nivelDePlan))].sort((a, b) => pos(a) - pos(b));
  if (misNivel === undefined) misNivel = leerNivel();
  if (!niveles.includes(misNivel)) misNivel = null;
  const actual = niveles.length === 1 ? niveles[0] : misNivel;
  await Promise.all([...new Map(mis.map(p => [p.asignatura_slug + "|" + p.nivel_slug, p])).values()].map(p => unidadesDe(p.asignatura_slug, p.nivel_slug)));
  const resumen = Object.fromEntries(niveles.map(k => [k, { cursos: new Set(), unidades: 0, atrasada: 0, observada: 0 }]));
  const grupos = new Map();
  mis.forEach(p => { const k = p.asignatura_slug + "|" + p.nivel_slug + "|" + (p.curso_id || p.curso); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); });
  const tarjetas = [];
  for (const l of grupos.values()) {
    const p0 = l[0];
    const unis = await unidadesDe(p0.asignatura_slug, p0.nivel_slug);
    const nums = [...new Set([...unis.map(u => u.numero), ...l.map(p => parseInt(p.unidad_n)).filter(Number.isInteger)])].sort((a, b) => a - b);
    const sinNum = l.filter(p => !Number.isInteger(parseInt(p.unidad_n)));
    const res = resumen[nivelDePlan(p0)];
    res.cursos.add(p0.curso); res.unidades += l.length;
    nums.forEach(n => { const ps = l.filter(p => parseInt(p.unidad_n) === n); (ps.length ? ps : [null]).forEach(p => { const k = estadoUnidad(p, n).k; if (k in res) res[k]++; }); });
    if (nivelDePlan(p0) !== actual) continue;
    const casillas = nums.map(n => {
      const t = n === 0 ? "Nivelación" : unis.find(u => u.numero === n)?.titulo || "";
      const ps = l.filter(p => parseInt(p.unidad_n) === n);
      const plazo = plazos[n] ? `<div class="muted">Entrega: ${fechaCL(plazos[n])}</div>` : "";
      if (!ps.length) { const e = estadoUnidad(null, n); return `<div class="uni vacia"><div class="un">Unidad ${n}</div><div class="ut">${esc(t)}</div>${plazo}${e.k === "atrasada" ? `<span class="pill warn">${e.txt}</span>` : ""}
        <button class="mini" data-crear='${esc(JSON.stringify({ asignatura_slug: p0.asignatura_slug, asignatura: p0.asignatura, nivel_slug: p0.nivel_slug, curso_id: p0.curso_id, curso: p0.curso, unidad_n: String(n), unidad_titulo: t }))}'>+ Planificar</button></div>`; }
      return ps.map(p => { const tot = p.filas.length, ok = p.filas.filter(f => f.abordado).length;
        const e = estadoUnidad(p, n);
        return `<div class="uni"><div class="un">Unidad ${n} <span class="pill ${e.cls}">${e.txt}</span></div><div class="ut">${esc(p.unidad_titulo || t)}</div>${plazo}
        <div class="muted">${tot} ${esTaller(p.asignatura_slug) ? "objetivos" : "OA"} · ${sumaHoras(p.filas)} h · <span class="pill ${ok === tot && tot ? "ok" : ""}">${ok}/${tot} abordados</span></div>
        <button class="mini pri" data-abrir="${esc(p.id)}">Abrir</button></div>`; }).join("");
    }).join("") + sinNum.map(p => `<div class="uni"><div class="un">Unidad ${esc(p.unidad_n || "?")}</div><div class="ut">${esc(p.unidad_titulo)}</div><button class="mini pri" data-abrir="${esc(p.id)}">Abrir</button></div>`).join("");
    const b0 = nums.includes(0) || esTaller(p0.asignatura_slug) ? "" : `<button class="mini" data-crear='${esc(JSON.stringify({ asignatura_slug: p0.asignatura_slug, asignatura: p0.asignatura, nivel_slug: p0.nivel_slug, curso_id: p0.curso_id, curso: p0.curso, unidad_n: "0", unidad_titulo: "Nivelación" }))}'>+ Unidad 0 (nivelación)</button>`;
    tarjetas.push(`<div class="card"><div class="row" style="margin-bottom:8px"><h3 style="margin:0;flex:1">${esc(p0.asignatura)} · ${esc(p0.curso)}</h3>${b0}</div><div class="unis">${casillas}</div></div>`);
  }
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  // al entrar directo al último nivel no deben pasar inadvertidos los avisos de los demás
  const otros = k => niveles.filter(n => n !== actual).reduce((s, n) => s + resumen[n][k], 0);
  const avisos = [otros("observada") && `${otros("observada")} con observaciones`, otros("atrasada") && plural(otros("atrasada"), "atrasada", "atrasadas")].filter(Boolean).join(" · ");
  const portada = !actual && niveles.length > 0;
  const nombresCursos = k => [...resumen[k].cursos].map(c => esc(c.replace(nivelNombre(k), "").trim())).filter(Boolean).join(" · ");
  const botones = portada ? `<div class="niveles">${niveles.map(k => { const x = resumen[k], np = paci.filter(p => nivelDePlan(p) === k).length;
    return `<button class="nivel" data-nivel="${esc(k)}"><span class="nn">${esc(nivelNombre(k))}</span>
      ${x.cursos.size ? `<span class="nc">${nombresCursos(k)}</span>
      <span class="muted">${plural(x.unidades, "unidad planificada", "unidades planificadas")}</span>` : ""}
      ${np ? `<span class="muted">${np} PACI</span>` : ""}
      ${x.observada ? `<span class="pill warn">${x.observada} con observaciones</span>` : ""}${x.atrasada ? `<span class="pill warn">${plural(x.atrasada, "atrasada", "atrasadas")}</span>` : ""}</button>`; }).join("")}</div>` : "";
  const paciNivel = paci.filter(p => nivelDePlan(p) === actual);
  v.innerHTML = `<div class="card">${actual && niveles.length > 1 ? `<div class="row" style="margin-bottom:10px"><button id="bNiveles">← Ver todos mis niveles (${niveles.length})</button>${avisos ? `<span class="pill warn">En otros niveles: ${avisos}</span>` : ""}</div>` : ""}
    <div class="row"><h2 style="margin:0;flex:1 1 220px">Mis planificaciones${actual ? " · " + esc(nivelNombre(actual)) : ""}</h2><button class="pri" id="bNueva">+ Nueva asignatura o curso</button></div>
    ${actual && nombresCursos(actual) ? `<p style="margin:6px 0 0"><b>Tus cursos:</b> ${nombresCursos(actual)}</p>` : ""}
    <p class="muted" style="margin:6px 0 0">${portada ? "Elige un nivel para ver sus planificaciones." : "Cada asignatura y curso se separa por unidades. Presiona «+ Planificar» en la unidad que quieras preparar."}</p>${botones}</div>
  ${portada ? "" : tarjetas.join("") || (niveles.length ? "" : `<div class="card"><p class="muted">Aún no tienes planificaciones. Presiona «+ Nueva asignatura o curso» para comenzar con la Unidad 1.</p></div>`)}
  ${paciNivel.length ? `<div class="card"><h2>Mis planificaciones PACI</h2>${tablaPaci(paciNivel)}</div>` : ""}`;
  document.querySelectorAll("[data-nivel]").forEach(b => b.onclick = async () => { abrirNivel(b.dataset.nivel); await render(); window.scrollTo(0, 0); });
  const bN = document.getElementById("bNiveles");
  if (bN) bN.onclick = () => { misNivel = null; render(); };
  enlazarPaci();
  document.getElementById("bNueva").onclick = () => render("editar", null);
  document.querySelectorAll("[data-crear]").forEach(b => b.onclick = () => render("editar", { nuevo: JSON.parse(b.dataset.crear) }));
  enlazarAbrir();
}
// carpeta abierta en "Todas las planificaciones" (null = portada con una carpeta por curso) y docente elegido
let cursoAbierto = null, docenteTodas = "", buscaCurso = "";
const sinTildes = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
async function vTodas(v) {
  const [ps] = await Promise.all([listarPlanes(), cargarPlazos(), cargarCursos()]);
  const utp = yo.rol === "utp", clave = p => p.curso_id || p.curso;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const docentes = [...new Map(ps.map(p => [p.docente_id, p.perfiles?.nombre || ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  if (!docentes.some(d => d[0] === docenteTodas)) docenteTodas = "";
  // dentro de un curso se ven todas: ahí filtra el buscador
  const lista = ps.filter(p => cursoAbierto || !docenteTodas || p.docente_id === docenteTodas);
  const carpetas = new Map();
  lista.forEach(p => { const k = clave(p); if (!carpetas.has(k)) { const c = cursosCache.find(c => c.id === p.curso_id); carpetas.set(k, { k, nombre: c ? nombreCurso(c) : p.curso || "Sin curso", nivel: nivelDePlan(p), orden: c?.orden ?? 99, planes: [] }); } carpetas.get(k).planes.push(p); });
  const pos = k => (ORDEN.indexOf(k) + 1) || 99;
  const todas = [...carpetas.values()].sort((a, b) => pos(a.nivel) - pos(b.nivel) || a.orden - b.orden || a.nombre.localeCompare(b.nombre));
  const abierta = carpetas.get(cursoAbierto);
  if (cursoAbierto && !abierta) { cursoAbierto = null; return vTodas(v); }
  const porRevisar = l => l.filter(p => estadoUnidad(p, parseInt(p.unidad_n)).k === "enviada").length;
  const aviso = l => utp && porRevisar(l) ? `<span class="pill info">${porRevisar(l)} por revisar</span>` : "";
  const filtro = `<div style="max-width:340px;margin-top:12px"><label for="fD">Ver planificaciones de</label><select id="fD"><option value="">Todos los docentes</option>${docentes.map(([id, n]) => `<option value="${esc(id)}" ${id === docenteTodas ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>`;
  // 7° y 8° tienen un solo curso cada uno: van juntos
  const titulo = c => /-basico$/.test(c.nivel) ? "7° y 8° básico" : nivelNombre(c.nivel);
  let cuerpo = "";
  if (abierta) {
    const grupos = new Map();
    abierta.planes.forEach(p => { const k = p.asignatura_slug + "|" + p.docente_id; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); });
    cuerpo = [...grupos.values()].sort((a, b) => a[0].asignatura.localeCompare(b[0].asignatura) || (a[0].perfiles?.nombre || "").localeCompare(b[0].perfiles?.nombre || "")).map(l => `<div class="card" data-busca="${esc(sinTildes(l[0].asignatura + " " + l[0].perfiles?.nombre))}"><h3 style="margin:0 0 10px">${esc(l[0].asignatura)} <span class="doc">· ${esc(l[0].perfiles?.nombre)}</span></h3><div class="unis">${
      l.sort((a, b) => (parseInt(a.unidad_n) || 0) - (parseInt(b.unidad_n) || 0)).map(p => { const e = estadoUnidad(p, parseInt(p.unidad_n)), tot = p.filas.length, ok = p.filas.filter(f => f.abordado).length;
        return `<div class="uni"><div class="un">Unidad ${esc(p.unidad_n || "?")} <span class="pill ${e.cls}">${e.txt}</span></div><div class="ut">${esc(p.unidad_titulo)}</div>
        <div class="muted">${esc(p.semestre)} · ${sumaHoras(p.filas)} h · ${ok}/${tot} ${esTaller(p.asignatura_slug) ? "objetivos" : "OA"} abordados</div>
        <div class="muted">Actualizada el ${new Date(p.actualizado).toLocaleDateString("es-CL")}</div>
        <button class="mini pri" data-abrir="${esc(p.id)}">Abrir</button></div>`; }).join("")}</div></div>`).join("");
  } else {
    cuerpo = [...new Set(todas.map(titulo))].map(t => `<h3 class="tnivel">${esc(t)}</h3><div class="niveles">${todas.filter(c => titulo(c) === t).map(c =>
      `<button class="nivel" data-curso="${esc(c.k)}"><span class="nn">${esc(c.nombre)}</span><span class="nc">${plural(c.planes.length, "planificación", "planificaciones")}</span>${aviso(c.planes)}</button>`).join("")}</div>`).join("") || `<p class="muted">Aún no hay planificaciones.</p>`;
  }
  v.innerHTML = abierta
    ? `<div class="card"><button id="bCarpetas">← Ver todos los cursos</button><h2 style="margin:12px 0 4px">${esc(abierta.nombre)}</h2><div class="row"><span>${plural(abierta.planes.length, "planificación", "planificaciones")}</span>${aviso(abierta.planes)}</div>
      <div class="row" style="margin-top:12px;align-items:flex-end;gap:12px"><div style="flex:1 1 240px;max-width:380px"><label for="bBus">Buscar por asignatura o docente</label><input id="bBus" type="search" autocomplete="off" placeholder="Ej.: matemática" value="${esc(buscaCurso)}"></div>
      <button class="pri" id="bLote"></button></div></div>${cuerpo}<div class="card hidden" id="sinRes"><p class="muted" style="margin:0">No hay planificaciones con esa búsqueda.</p></div>`
    : `<div class="card"><h2>${utp ? "Planificaciones del establecimiento" : "Planificaciones del liceo (solo lectura)"}</h2><p class="muted" style="margin:0">Elige un curso para ver sus planificaciones, ordenadas por asignatura.</p>${filtro}${cuerpo}</div>`;
  document.querySelectorAll("[data-curso]").forEach(b => b.onclick = async () => { cursoAbierto = b.dataset.curso; buscaCurso = docentes.find(d => d[0] === docenteTodas)?.[1] || ""; await render(); window.scrollTo(0, 0); });
  if (abierta) document.getElementById("bCarpetas").onclick = () => { cursoAbierto = null; render(); };
  const fD = document.getElementById("fD");
  if (fD) fD.onchange = () => { docenteTodas = fD.value; render(); };
  enlazarAbrir();
  if (!abierta) return;
  const bBus = document.getElementById("bBus"), bLote = document.getElementById("bLote");
  let ids = [];
  const buscar = () => {
    buscaCurso = bBus.value; document.getElementById("lote")?.remove();
    // primero la frase tal cual ("ana soto"); si nadie calza, que estén todas las palabras ("matemática soto")
    const frase = sinTildes(buscaCurso).trim().replace(/\s+/g, " "), grupos = [...v.querySelectorAll("[data-busca]")];
    const exacta = grupos.some(c => c.dataset.busca.includes(frase));
    grupos.forEach(c => c.classList.toggle("hidden", !(exacta ? c.dataset.busca.includes(frase) : frase.split(" ").every(x => c.dataset.busca.includes(x)))));
    ids = [...v.querySelectorAll("[data-busca]:not(.hidden) [data-abrir]")].map(b => b.dataset.abrir);
    bLote.textContent = ids.length === abierta.planes.length ? `Imprimir todo el curso (${ids.length})` : `Imprimir lo que se ve (${ids.length})`;
    bLote.disabled = !ids.length; document.getElementById("sinRes").classList.toggle("hidden", !!ids.length);
  };
  bBus.oninput = buscar; buscar();
  bLote.onclick = () => imprimirLote(v, abierta.nombre, ids.map(id => abierta.planes.find(p => p.id === id)));
}
// imprime varias planificaciones de una vez, cada una desde una hoja nueva
function imprimirLote(v, curso, planes) {
  const borradores = planes.filter(p => !p.entregado_en).length;
  $modal.innerHTML = `<div class="card"><h2>Imprimir ${esc(curso)}</h2><p id="mCta"></p>
    ${borradores ? `<label class="check" style="font-size:15px;margin:10px 0"><input type="checkbox" id="mBor"> Incluir también ${borradores === 1 ? "1 borrador que aún no se envía" : borradores + " borradores que aún no se envían"} a UTP</label>` : ""}
    <p class="muted">Para guardarlas en un solo archivo, elige «Guardar como PDF» en la ventana de impresión.</p>
    <div class="row"><button class="pri" id="mImp">Imprimir</button><button id="mNo">Cancelar</button></div><p id="mMsg" class="muted" role="status"></p></div>`;
  $modal.classList.remove("hidden");
  const g = id => document.getElementById(id), cerrar = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; };
  const elegidas = () => planes.filter(p => p.entregado_en || g("mBor")?.checked);
  const contar = () => { const n = elegidas().length; g("mCta").textContent = n ? `${n === 1 ? "Se imprimirá 1 planificación" : `Se imprimirán ${n} planificaciones`}. Cada una comienza en una hoja nueva.` : "Aquí solo hay borradores."; g("mImp").disabled = !n; };
  if (g("mBor")) g("mBor").onchange = contar;
  contar(); g("mNo").onclick = cerrar; g("mImp").focus();
  g("mImp").onclick = async () => {
    const orden = elegidas().map(p => p.id), msg = g("mMsg"); let cancelado = false;
    g("mImp").disabled = true; if (g("mBor")) g("mBor").disabled = true;
    g("mNo").onclick = () => { cancelado = true; cerrar(); };
    try {
      msg.textContent = "Preparando las hojas…";
      const { data, error } = await sb.from("planificaciones").select("*,perfiles!planificaciones_docente_id_fkey(nombre)").in("id", orden);
      if (error) throw error;
      await ponerNombres(data);
      const hojas = [];
      for (const id of orden) { const p = data.find(x => x.id === id); if (p) hojas.push(await vEditor({ hoja: p })); if (cancelado) return; }
      if (hojas.length < orden.length) throw new Error("falta una planificación; recarga la página e intenta otra vez");
      g("lote")?.remove();
      v.insertAdjacentHTML("beforeend", `<div id="lote" class="print-only">${hojas.map(h => `<div class="card hoja-wrap"><div class="hoja">${h}</div></div>`).join("")}</div>`);
      cerrar(); setTimeout(() => window.print(), 80);
    } catch (e) { if (cancelado) return; msg.textContent = "No se pudo preparar la impresión: " + (e.message || e); contar(); if (g("mBor")) g("mBor").disabled = false; }
  };
}
async function vCobertura(v) {
  const [ps, idx] = await Promise.all([listarPlanes(), cargarIndice()]);
  const grupos = {};
  ps.filter(p => !esTaller(p.asignatura_slug)).forEach(p => { const k = p.curso + "|" + p.asignatura_slug; (grupos[k] ??= []).push(p); });
  const filas = Object.values(grupos).map(l => {
    const ref = idx.find(i => i.asignatura_slug === l[0].asignatura_slug && i.nivel_slug === l[0].nivel_slug);
    const fuentes = prestado(l[0].asignatura_slug, l[0].nivel_slug);
    const total = fuentes ? fuentes.reduce((t, x) => { const i = idx.find(i => i.asignatura_slug === x.a && i.nivel_slug === x.n); return t + (i ? (x.eje ? i.ejes[x.eje] || 0 : i.total) : 0); }, 0) : (ref ? ref.total : 0);
    const plan = new Set(), ok = new Set();
    l.forEach(p => p.filas.forEach(f => { if (f.oa && (!f.nivel || f.nivel === p.nivel_slug || prestado(p.asignatura_slug, p.nivel_slug)?.some(x => x.n === f.nivel))) { plan.add(f.oa); if (f.abordado) ok.add(f.oa); } }));
    const pc = total ? Math.min(100, Math.round(ok.size * 100 / total)) : 0, pp = total ? Math.min(100, Math.round(plan.size * 100 / total)) : 0;
    return { curso: l[0].curso, asig: l[0].asignatura, plan: plan.size, ok: ok.size, total, pc, pp, docentes: [...new Set(l.map(p => p.perfiles?.nombre))].join(", ") };
  }).sort((a, b) => (a.curso + a.asig).localeCompare(b.curso + b.asig));
  v.innerHTML = `<div class="card"><div class="row"><h2 style="margin:0;flex:1">Cobertura curricular</h2>${filas.length ? `<button id="bXls">Descargar Excel (CSV)</button>` : ""}</div>
   <p class="muted">Por curso y asignatura: OA del programa (sin contar OA de habilidades y actitudes) incluidos en alguna unidad y marcados como abordados.</p>
   ${filas.length ? `<div class="scroll"><table class="list"><tr><th>Curso</th><th>Asignatura</th><th>Docente(s)</th><th>OA planificados</th><th>OA abordados</th></tr>
   ${filas.map(f => `<tr><td>${esc(f.curso)}</td><td>${esc(f.asig)}</td><td>${esc(f.docentes)}</td>
   <td><span class="bar"><div style="width:${f.pp}%;background:#9ccfb0"></div></span> ${f.pp}% <span class="muted">(${f.plan}/${f.total})</span></td>
   <td><span class="bar"><div style="width:${f.pc}%"></div></span> ${f.pc}% <span class="muted">(${f.ok}/${f.total})</span></td></tr>`).join("")}</table></div>` : `<p class="muted">Sin planificaciones todavía.</p>`}</div>`;
  const bX = document.getElementById("bXls");
  if (bX) bX.onclick = () => descargarCSV(`cobertura-curricular-${hoyISO()}.csv`, [["Curso", "Asignatura", "Docente(s)", "OA planificados", "OA abordados", "OA del programa", "Planificado (%)", "Abordado (%)"],
    ...filas.map(f => [f.curso, f.asig, f.docentes, f.plan, f.ok, f.total, f.pp, f.pc])]);
}
// Seguimiento: una tarjeta por docente o por asignatura; al abrirla, sus cursos con el estado de cada unidad
let seguirPor = "docente", seguirAbierto = null;
let colaRevision = null;   // {ids, de}: lo que falta revisar en la tarjeta abierta, para pasar de una a otra sin volver
async function vSeguimiento(v) {
  const [ps] = await Promise.all([listarPlanes(), cargarPlazos(true), cargarCursos()]);
  const maxU = Math.max(4, ...Object.keys(plazos).map(Number), ...ps.map(p => parseInt(p.unidad_n) || 0));
  const nums = (ps.some(p => String(p.unidad_n) === "0") ? [0] : []).concat(Array.from({ length: maxU }, (_, i) => i + 1));
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const grupos = new Map();
  ps.forEach(p => { const k = p.docente_id + "|" + p.asignatura_slug + "|" + (p.curso_id || p.curso); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); });
  const filas = [...grupos.values()].map(l => { const c = cursosCache.find(c => c.id === l[0].curso_id);
    return { docId: l[0].docente_id, slug: l[0].asignatura_slug, cursoId: l[0].curso_id || l[0].curso, docente: l[0].perfiles?.nombre || "", curso: c ? nombreCurso(c) : l[0].curso || "Sin curso", asig: l[0].asignatura,
      pos: ((ORDEN.indexOf(nivelDePlan(l[0])) + 1) || 99) * 1000 + (c?.orden ?? 99),
      celdas: nums.map(n => { const p = l.find(x => parseInt(x.unidad_n) === n); return { n, p, e: estadoUnidad(p, n) }; }) }; })
    .sort((a, b) => a.docente.localeCompare(b.docente) || a.pos - b.pos || a.curso.localeCompare(b.curso) || a.asig.localeCompare(b.asig));
  const cuenta = (l, k) => l.reduce((s, f) => s + f.celdas.filter(c => c.e.k === k).length, 0);
  const porDoc = seguirPor === "docente";
  const tarjetas = new Map();
  filas.forEach(f => { const k = porDoc ? f.docId : f.slug; if (!tarjetas.has(k)) tarjetas.set(k, { k, nombre: porDoc ? f.docente : f.asig, filas: [] }); tarjetas.get(k).filas.push(f); });
  const abierta = tarjetas.get(seguirAbierto);
  if (!abierta) seguirAbierto = null;
  const marcas = l => [["enviada", "info", n => `${n} por revisar`], ["atrasada", "warn", n => plural(n, "atrasada", "atrasadas")], ["observada", "warn", n => `${n} con observaciones`]]
    .map(([k, cls, t]) => cuenta(l, k) ? `<span class="pill ${cls}">${t(cuenta(l, k))}</span>` : "").join(" ");
  if (abierta) {
    // primero los cursos con algo por revisar; el resto queda más abajo
    const pend = abierta.filas.filter(f => cuenta([f], "enviada")), resto = abierta.filas.filter(f => !cuenta([f], "enviada"));
    const ids = pend.flatMap(f => f.celdas.filter(c => c.e.k === "enviada").map(c => c.p.id));
    const fila = f => `<div class="segfila"><div class="segnom"><b>${esc(f.curso)}</b><span>${esc(porDoc ? f.asig : f.docente)}</span></div><div class="seguni">${f.celdas.map(c => {
      const t = `<b>Unidad ${c.n}</b><span>${c.e.k === "enviada" ? "Revisar" + (c.e.txt === "Enviada" ? "" : " · " + esc(c.e.txt.replace(/^Enviada /, ""))) : esc(c.e.txt)}</span>`;
      return c.p ? `<button class="segcel ${c.e.k === "enviada" ? "pri" : c.e.cls}" data-rev="${esc(c.p.id)}">${t}</button>` : `<div class="segcel vacia ${c.e.cls}">${t}</div>`; }).join("")}</div></div>`;
    v.innerHTML = `<div class="card"><button id="bSeg">← Ver ${porDoc ? "todos los docentes" : "todas las asignaturas"}</button>
      <h2 style="margin:12px 0 4px">${esc(abierta.nombre)}</h2><div class="row">${marcas(abierta.filas) || `<span class="muted">Sin pendientes.</span>`}</div>
      ${ids.length ? `<p class="muted" style="margin:8px 0 12px">Los botones verdes son las unidades que esperan tu revisión.</p><button class="pri" id="bEmpezar">${ids.length === 1 ? "Revisar la pendiente" : `Revisar las ${ids.length}, una tras otra`}</button>` : ""}</div>
      ${pend.length ? `<div class="card"><h2>Por revisar</h2>${pend.map(fila).join("")}</div>` : ""}
      ${resto.length ? `<div class="card"><h2>${pend.length ? "Otros cursos, sin nada por revisar" : "Sin nada por revisar"}</h2>${resto.map(fila).join("")}</div>` : ""}`;
    const abrir = id => { colaRevision = { ids: ids.slice(), de: abierta.nombre }; render("editar", id).then(() => window.scrollTo(0, 0)); };
    document.getElementById("bSeg").onclick = () => { seguirAbierto = null; render(); };
    if (ids.length) document.getElementById("bEmpezar").onclick = () => abrir(ids[0]);
    v.querySelectorAll("[data-rev]").forEach(b => b.onclick = () => abrir(b.dataset.rev));
    return;
  }
  const lista = [...tarjetas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const conP = lista.filter(t => cuenta(t.filas, "enviada")), sinP = lista.filter(t => !cuenta(t.filas, "enviada"));
  const tarjeta = t => { const cursos = new Set(t.filas.map(f => f.cursoId)).size, docs = new Set(t.filas.map(f => f.docId)).size;
    return `<button class="nivel" data-seg="${esc(t.k)}"><span class="nn">${esc(t.nombre)}</span><span class="nc">${plural(cursos, "curso", "cursos")}${porDoc ? "" : " · " + plural(docs, "docente", "docentes")}</span><span class="row">${marcas(t.filas)}</span></button>`; };
  const definidas = nums.filter(n => n > 0 && plazos[n]);
  v.innerHTML = `<div class="card"><div class="row"><h2 style="margin:0;flex:1 1 240px">Seguimiento de planificaciones</h2>${filas.length ? `<button id="bXls">Descargar Excel (CSV)</button>` : ""}</div>
    <p><span class="pill info">Por revisar: ${cuenta(filas, "enviada")}</span> <span class="pill warn">Atrasadas: ${cuenta(filas, "atrasada")}</span> <span class="pill warn">Con observaciones: ${cuenta(filas, "observada")}</span> <span class="pill ok">Aprobadas: ${cuenta(filas, "aprobada")}</span></p>
    ${filas.length ? `<div class="row"><b>Ver por</b><div class="seg" role="group" aria-label="Ver por"><button data-por="docente" aria-pressed="${porDoc}">Docente</button><button data-por="asignatura" aria-pressed="${!porDoc}">Asignatura</button></div></div>
    ${conP.length ? `<h3 class="tnivel">Con planificaciones por revisar (${conP.length})</h3><div class="niveles">${conP.map(tarjeta).join("")}</div>` : `<p><b>No hay planificaciones por revisar.</b></p>`}
    ${sinP.length ? `<h3 class="tnivel">Sin nada por revisar (${sinP.length})</h3><div class="niveles">${sinP.map(tarjeta).join("")}</div>` : ""}
    <p class="muted" style="margin:14px 0 0">Aparecen los docentes que ya comenzaron alguna planificación.</p>` : `<p class="muted">Aún no hay planificaciones.</p>`}</div>
    <details class="card fechas"><summary>Fechas de entrega por unidad <span class="muted">${definidas.length ? definidas.map(n => `Unidad ${n}: ${fechaCL(plazos[n])}`).join(" · ") : "Aún sin definir"}</span></summary>
    <p class="muted">Rigen para todas las asignaturas. Si una unidad no se ha enviado a UTP al pasar la fecha, aparece como atrasada.</p>
    <div class="row" style="flex-wrap:wrap;gap:12px">${nums.filter(n => n > 0).map(n => `<div><label for="pz${n}">Unidad ${n}</label><input type="date" id="pz${n}" data-pz="${n}" value="${esc(plazos[n] || "")}"></div>`).join("")}
    <div style="align-self:flex-end"><button class="pri" id="bPz">Guardar fechas</button> <span id="pzMsg" class="muted"></span></div></div></details>`;
  document.querySelectorAll("[data-por]").forEach(b => b.onclick = () => { seguirPor = b.dataset.por; render(); });
  document.querySelectorAll("[data-seg]").forEach(b => b.onclick = async () => { seguirAbierto = b.dataset.seg; await render(); window.scrollTo(0, 0); });
  bPz.onclick = async () => {
    const filasPz = [], borrar = [];
    document.querySelectorAll("[data-pz]").forEach(i => i.value ? filasPz.push({ numero: +i.dataset.pz, fecha: i.value }) : borrar.push(+i.dataset.pz));
    let r = filasPz.length ? await sb.from("plazos_unidad").upsert(filasPz) : { error: null };
    if (!r.error && borrar.length) r = await sb.from("plazos_unidad").delete().in("numero", borrar);
    if (r.error) { pzMsg.textContent = r.error.message; return; }
    render();
  };
  const bX = document.getElementById("bXls");
  if (bX) bX.onclick = () => descargarCSV(`seguimiento-unidades-${hoyISO()}.csv`, [["Docente", "Curso", "Asignatura", ...nums.map(n => "Unidad " + n)],
    ...filas.map(f => [f.docente, f.curso, f.asig, ...f.celdas.map(c => c.e.txt)])]);
}
async function vDocentes(v) {
  const { data, error } = await sb.from("perfiles").select("*").order("aprobado").order("nombre");
  if (error) throw error;
  const pend = data.filter(p => !p.aprobado && p.rol !== "utp").length;
  v.innerHTML = `<div class="card"><h2>Docentes registrados</h2>
   ${pend ? `<div class="aviso">${pend} cuenta(s) esperan aprobación.</div>` : ""}
   <div class="scroll"><table class="list"><tr><th>Nombre</th><th>Correo</th><th>Asignaturas</th><th>Registro</th><th>Estado</th><th>Rol</th><th>Contraseña</th><th></th></tr>
   ${data.map(p => { const ok = p.aprobado || p.rol === "utp";
     return `<tr><td>${esc(p.nombre)}</td><td>${esc(p.correo)}</td><td>${esc(p.asignaturas)}</td><td class="muted">${new Date(p.creado).toLocaleDateString("es-CL")}</td>
     <td>${ok ? `<span class="pill ok">Aprobada</span>${p.id !== yo.id ? ` <button class="mini del" data-apr="${esc(p.id)}" data-v="0">Suspender</button>` : ""}`
              : `<span class="pill">Pendiente</span> <button class="mini pri" data-apr="${esc(p.id)}" data-v="1">Aprobar</button>`}</td>
     <td><select data-rol="${esc(p.id)}" ${p.id === yo.id ? "disabled" : ""} aria-label="Rol"><option value="docente" ${p.rol === "docente" ? "selected" : ""}>Docente</option><option value="diferencial" ${p.rol === "diferencial" ? "selected" : ""}>Educador/a diferencial</option><option value="utp" ${p.rol === "utp" ? "selected" : ""}>UTP</option></select></td>
     <td>${p.id !== yo.id ? `<button class="mini" data-clave="${esc(p.id)}" data-nom="${esc(p.nombre)}" title="Para quien olvidó su contraseña">Clave temporal</button>` : ""}</td>
     <td>${p.id !== yo.id ? `<button class="mini del" data-elim="${esc(p.id)}" data-nom="${esc(p.nombre)}" data-correo="${esc(p.correo)}" title="Eliminar la cuenta definitivamente">Eliminar</button>` : ""}</td></tr>`; }).join("")}
   </table></div><p class="muted">Solo las cuentas aprobadas pueden ver y crear planificaciones. Un usuario UTP ve, edita y reasigna todas las planificaciones. Un educador diferencial ve todas, sin crear ni editar, y registra la revisión PIE de las planificaciones PACI.</p></div>
   <div class="card"><h2>Respaldo de la plataforma</h2>
   <p class="muted">Cada día se guarda una copia automática en un lugar privado. Aquí puedes descargar una copia completa en este momento. Contiene datos de docentes y estudiantes: guárdala en un lugar seguro y no la compartas. No incluye contraseñas.</p>
   <div class="row"><button id="bResp">Descargar respaldo</button><span id="respMsg" class="muted" role="status"></span></div></div>`;
  document.getElementById("bResp").onclick = descargarRespaldo;
  document.querySelectorAll("[data-rol]").forEach(s => s.onchange = async () => {
    const cambios = { rol: s.value }; if (s.value !== "docente") cambios.aprobado = true;
    const { error } = await sb.from("perfiles").update(cambios).eq("id", s.dataset.rol);
    if (error) alertaVista(v, error.message); else render();
  });
  document.querySelectorAll("[data-elim]").forEach(b => b.onclick = async () => {
    const id = b.dataset.elim;
    const [r1, r2] = await Promise.all([sb.from("planificaciones").select("id", { count: "exact", head: true }).eq("docente_id", id),
      sb.from("planificaciones_paci").select("id", { count: "exact", head: true }).eq("docente_id", id)]);
    const n = (r1.count || 0) + (r2.count || 0);
    if (!(await confirmar(`¿Eliminar definitivamente la cuenta de ${b.dataset.nom} (${b.dataset.correo})? ${n ? `También se borrarán sus ${n} planificación(es). ` : "No tiene planificaciones. "}No se puede deshacer desde la plataforma. Si solo quieres quitarle el acceso por un tiempo, usa «Suspender».`))) return;
    b.disabled = true;
    const { data, error } = await sb.functions.invoke("eliminar-usuario", { body: { id } });
    if (error || !data?.ok) { b.disabled = false; let m = error?.message || "Error desconocido"; try { m = (await error.context.json()).error || m; } catch (_) {} alertaVista(v, "No se pudo eliminar la cuenta: " + m); return; }
    await render();
    alertaVista(document.getElementById("vista") || $app, `Cuenta de ${b.dataset.nom} eliminada${data.planificaciones + data.paci ? `, junto con ${data.planificaciones + data.paci} planificación(es)` : ""}.`);
  });
  document.querySelectorAll("[data-clave]").forEach(b => b.onclick = async () => {
    if (!(await confirmar(`¿Crear una clave temporal para ${b.dataset.nom}? Su contraseña actual dejará de funcionar y deberá crear una nueva al ingresar.`))) return;
    b.disabled = true;
    const { data, error } = await sb.functions.invoke("clave-temporal", { body: { id: b.dataset.clave } });
    b.disabled = false;
    if (error || !data?.clave) { let m = error?.message || "Error desconocido"; try { m = (await error.context.json()).error || m; } catch (_) {} alertaVista(v, "No se pudo crear la clave temporal: " + m); return; }
    $modal.innerHTML = `<div class="card"><h2>Clave temporal</h2><p>Entrégale esta clave a <b>${esc(b.dataset.nom)}</b> de forma personal (no por un grupo):</p>
      <p style="font-size:26px;font-weight:700;letter-spacing:3px;text-align:center;font-family:monospace">${esc(data.clave)}</p>
      <p class="muted">Al ingresar con ella, la plataforma le pedirá crear su propia contraseña. Esta clave no se vuelve a mostrar.</p>
      <div class="row"><button class="pri" id="mOk">Listo</button></div></div>`;
    $modal.classList.remove("hidden");
    document.getElementById("mOk").onclick = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; };
  });
  document.querySelectorAll("[data-apr]").forEach(b => b.onclick = async () => {
    const { error } = await sb.from("perfiles").update({ aprobado: b.dataset.v === "1" }).eq("id", b.dataset.apr);
    if (error) alertaVista(v, error.message); else render();
  });
}
async function descargarRespaldo() {
  const b = document.getElementById("bResp"), msg = document.getElementById("respMsg");
  b.disabled = true; msg.className = "muted"; msg.textContent = "Preparando la copia…";
  try {
    const { data, error } = await sb.rpc("respaldo_completo");
    if (error) throw error;
    descargarArchivo(`respaldo-planificacion-${hoyISO()}.json`, JSON.stringify(data), "application/json");
    msg.textContent = `Copia descargada: ${data.conteos.planificaciones} planificaciones, ${data.conteos.planificaciones_paci} planificaciones PACI y ${data.conteos.perfiles} cuentas.`;
  } catch (e) { msg.className = "error"; msg.textContent = "No se pudo generar el respaldo: " + (e.message || e); }
  b.disabled = false;
}
async function vCurriculo(v) {
  indice = null;
  const idx = await cargarIndice();
  v.innerHTML = `<div class="card"><h2>Currículo cargado</h2>
    <p class="muted">OA de contenido por asignatura y nivel, tomados de los programas de estudio del Mineduc.</p>
    <div class="scroll"><table class="list"><tr><th>Asignatura</th><th>Nivel</th><th>OA de contenido</th></tr>
    ${idx.map(i => `<tr><td>${esc(i.asignatura)}</td><td>${esc(nivelNombre(i.nivel_slug))}</td><td>${i.total}</td></tr>`).join("")}</table></div></div>
    <div class="card"><h2>Cargar o actualizar currículo</h2>
    <p class="muted">Sube el archivo <b>curriculo.json</b>. Los OA que ya existen se actualizan (por asignatura, nivel y código) y los nuevos se agregan. Las planificaciones no se modifican.</p>
    <input type="file" id="fCur" accept=".json,application/json"><p><button class="pri" id="bCargar" disabled>Cargar</button></p><div id="cMsg"></div></div>`;
  await editorUnidades(v, idx);
  let datos = null;
  fCur.onchange = async () => {
    cMsg.textContent = ""; datos = null; bCargar.disabled = true;
    try {
      const j = JSON.parse(await fCur.files[0].text());
      if (!Array.isArray(j) || !j.every(o => o.asignatura_slug && o.nivel_slug && o.codigo && o.texto)) throw new Error("El archivo no tiene el formato esperado.");
      datos = j; bCargar.disabled = false;
      cMsg.textContent = `${j.length} objetivos listos para cargar (${j.filter(o => (o.tipo || "OA") === "OA").length} OA de contenido).`;
    } catch (e) { cMsg.innerHTML = `<span class="error">${esc(e.message)}</span>`; }
  };
  bCargar.onclick = async () => {
    bCargar.disabled = true;
    const filas = datos.map(d => ({ asignatura: d.asignatura, asignatura_slug: d.asignatura_slug, nivel: d.nivel, nivel_slug: d.nivel_slug, plan: d.plan ?? null,
      codigo: d.codigo, numero: Number.isInteger(d.numero) ? d.numero : null, letra: d.letra ?? null, tipo: d.tipo || "OA", eje: d.eje ?? null,
      priorizado: !!d.priorizado, texto: d.texto, indicadores: Array.isArray(d.indicadores) ? d.indicadores : [],
      unidades: Array.isArray(d.unidades) ? d.unidades.filter(Number.isInteger) : null, unidad_titulos: d.unidad_titulos ?? null, fuente_pdf: d.fuente_pdf ?? null }))
      .filter(d => d.tipo === "OA");
    for (let i = 0; i < filas.length; i += 200) {
      cMsg.textContent = `Cargando… ${i} de ${filas.length}`;
      const { error } = await sb.from("curriculo_oa").upsert(filas.slice(i, i + 200), { onConflict: "asignatura_slug,nivel_slug,codigo" });
      if (error) { cMsg.innerHTML = `<span class="error">Error en el lote ${i / 200 + 1}: ${esc(error.message)}</span>`; bCargar.disabled = false; return; }
    }
    // títulos de unidad que trae el archivo -> tabla de unidades (no borra los que ya existen)
    const tit = new Map();
    filas.forEach(d => { if (d.unidad_titulos && typeof d.unidad_titulos === "object")
      Object.entries(d.unidad_titulos).forEach(([n, t]) => { const num = parseInt(n), tt = String(t || "").trim();
        if (num >= 1 && num <= 12 && tt) { const k = d.asignatura_slug + "|" + d.nivel_slug + "|" + num; if (!tit.has(k) || tt.length > tit.get(k).titulo.length) tit.set(k, { asignatura_slug: d.asignatura_slug, nivel_slug: d.nivel_slug, numero: num, titulo: tt }); } }); });
    const lt = [...tit.values()];
    for (let i = 0; i < lt.length; i += 200) {
      const { error } = await sb.from("unidades_programa").upsert(lt.slice(i, i + 200));
      if (error) { cMsg.innerHTML = `<span class="error">OA cargados, pero falló la carga de títulos de unidad: ${esc(error.message)}</span>`; return; }
    }
    Object.keys(cacheCurr).forEach(k => delete cacheCurr[k]); Object.keys(cacheUni).forEach(k => delete cacheUni[k]);
    cMsg.textContent = `Listo: ${filas.length} objetivos y ${lt.length} títulos de unidad cargados.`;
    setTimeout(() => render(), 2500);
  };
}
async function vCursos(v) {
  await cargarCursos(true);
  v.innerHTML = `<div class="card"><h2>Cursos del liceo</h2>
    <p class="muted">Escribe el nombre propio de cada curso (por ejemplo, Tralcán o Aucán). En la planificación aparece como «2° medio Tralcán». Los docentes eligen el curso de esta lista.</p>
    <div class="grid g2">${NIVELES.map(([k, n]) => `<div class="card" style="margin:0"><h3 style="margin-top:0">${n}</h3>
      ${cursosDe(k).map(c => `<div class="row" style="margin-bottom:6px"><input value="${esc(c.nombre)}" placeholder="(curso único, sin nombre)" data-cren="${esc(c.id)}" aria-label="Nombre del curso" style="flex:1"><button class="mini del" data-cdel="${esc(c.id)}">Quitar</button></div>`).join("") || `<p class="muted">Sin cursos todavía.</p>`}
      <div class="row"><input placeholder="Nombre del curso" data-cnew="${k}" aria-label="Nuevo curso de ${n}" style="flex:1"><button class="mini pri" data-cadd="${k}">Agregar</button></div></div>`).join("")}</div>
    <div id="cuMsg" class="muted" style="margin-top:8px"></div></div>`;
  const msg = t => cuMsg.textContent = t;
  document.querySelectorAll("[data-cadd]").forEach(b => b.onclick = async () => {
    const inp = document.querySelector(`[data-cnew="${b.dataset.cadd}"]`), nombre = inp.value.trim();
    if (!nombre) return;
    const { error } = await sb.from("cursos").insert({ nivel_slug: b.dataset.cadd, nombre, orden: cursosDe(b.dataset.cadd).length });
    if (error) return msg(/duplicate|unique/i.test(error.message) ? "Ese curso ya existe." : error.message);
    render();
  });
  document.querySelectorAll("[data-cren]").forEach(inp => inp.onchange = async () => {
    const nombre = inp.value.trim(), c = cursosCache.find(x => x.id === inp.dataset.cren);
    const { error } = await sb.from("cursos").update({ nombre }).eq("id", c.id);
    if (error) return msg(error.message);
    c.nombre = nombre;
    await sb.from("planificaciones").update({ curso: nombreCurso(c) }).eq("curso_id", c.id); msg("Nombre guardado ✓ (las planificaciones de ese curso se actualizaron)");
  });
  document.querySelectorAll("[data-cdel]").forEach(b => b.onclick = async () => {
    const c = cursosCache.find(x => x.id === b.dataset.cdel);
    if (!(await confirmar(`¿Quitar el curso ${nombreCurso(c)}? Sus planificaciones se conservan.`))) return;
    const { error } = await sb.from("cursos").delete().eq("id", c.id);
    if (error) return msg(/estudiantes_paci/.test(error.message) ? "Ese curso tiene estudiantes con PACI. Muévelos a otro curso o elimínalos antes de quitarlo." : error.message);
    render();
  });
}
async function editorUnidades(v, idx) {
  const box = document.createElement("div"); box.className = "card";
  box.innerHTML = `<h2>Títulos de las unidades</h2><p class="muted">Vienen de los programas de estudio. Los que están vacíos no venían en el programa o no se pudieron leer: puedes completarlos o corregirlos aquí.</p>
    <select id="uProg" aria-label="Programa"><option value="">Elige asignatura y nivel…</option>${idx.map(i => `<option value="${esc(i.asignatura_slug + "|" + i.nivel_slug)}">${esc(i.asignatura)} · ${esc(nivelNombre(i.nivel_slug))}</option>`).join("")}</select>
    <div id="uLista" style="margin-top:10px"></div>`;
  v.prepend(box);
  uProg.onchange = async () => {
    if (!uProg.value) { uLista.innerHTML = ""; return; }
    const [a, n] = uProg.value.split("|");
    const us = (await unidadesDe(a, n, true)).slice();
    const pinta = () => { uLista.innerHTML = us.map((u, i) => `<div class="row" style="margin-bottom:6px"><b style="width:80px">Unidad ${u.numero}</b><input data-ut="${i}" value="${esc(u.titulo)}" style="flex:1" aria-label="Título unidad ${u.numero}"></div>`).join("")
      + `<div class="row"><button class="mini" id="uMas">+ Agregar unidad</button><button class="mini pri" id="uGuardar">Guardar títulos</button><span id="uMsg" class="muted"></span></div>`;
      uMas.onclick = () => { leerU(); us.push({ numero: (us.at(-1)?.numero || 0) + 1, titulo: "" }); pinta(); };
      uGuardar.onclick = async () => { leerU();
        const { error } = await sb.from("unidades_programa").upsert(us.map(u => ({ asignatura_slug: a, nivel_slug: n, numero: u.numero, titulo: u.titulo.trim() })));
        uMsg.textContent = error ? error.message : "Guardado ✓"; if (!error) await unidadesDe(a, n, true); }; };
    const leerU = () => document.querySelectorAll("[data-ut]").forEach(i => us[+i.dataset.ut].titulo = i.value);
    pinta();
  };
}
function alertaVista(v, m) { v.insertAdjacentHTML("afterbegin", `<div class="aviso">${esc(m)}</div>`); }

// ---------- editor de unidad ----------
// ---------- formato de texto (negrita, cursiva, subrayado y viñetas) ----------
// El texto se guarda simple, igual que siempre (f.foco, f.ind). El formato va aparte, en f.fmt = { "texto": [[desde, hasta, "biu"], …] }.
// Nunca se guarda ni se lee HTML: al mostrar, cada trozo pasa por esc() y solo se agregan las etiquetas b, i y u.
const MARCA = { b: "bold", i: "italic", u: "underline" }, VIN = "• ";
const rangos = (f, t) => {
  const l = f.fmt && typeof f.fmt === "object" && Object.hasOwn(f.fmt, t) ? f.fmt[t] : null; let fin = 0;
  return (Array.isArray(l) ? l : []).filter(x => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[0] >= fin && x[1] > x[0] && x[1] <= t.length && /^[biu]{1,3}$/.test(x[2]) && (fin = x[1]));
};
const trozo = (t, rs, a, b) => {
  let h = "", p = a;
  for (const [x, y, m] of rs) {
    const d = Math.max(x, a), e = Math.min(y, b); if (d >= e) continue;
    const k = ["b", "i", "u"].filter(c => m.includes(c));
    h += esc(t.slice(p, d)) + k.map(c => `<${c}>`).join("") + esc(t.slice(d, e)) + k.reverse().map(c => `</${c}>`).join(""); p = e;
  }
  return h + esc(t.slice(p, b));
};
const conFormato = (f, txt) => { const t = String(txt ?? ""); return trozo(t, rangos(f, t), 0, t.length); };
// en la casilla, cada línea es un <div>
const lineasRico = (txt, rs) => { let p = 0; return txt.split("\n").map(l => { const h = trozo(txt, rs, p, p + l.length); p += l.length + 1; return `<div>${h || "<br>"}</div>`; }).join(""); };
const editorRico = (f, i) => { const t = String(f.foco ?? ""); return `<div class="rico screen-only${t ? "" : " vacio"}" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Actividades principales y evaluación" data-foco="${i}" data-ph="• Actividad clave 1: …&#10;• Actividad clave 2: …&#10;• Evaluación (tipo / ejemplo): …">${lineasRico(t, rangos(f, t))}</div>`; };
const barra = vin => `<div class="barra noprint" role="toolbar" aria-label="Formato del texto"><button type="button" data-f="b"><b>Negrita</b></button><button type="button" data-f="i"><i>Cursiva</i></button><button type="button" data-f="u"><u>Subrayado</u></button>${vin ? `<button type="button" data-f="v">• Viñetas</button>` : ""}<span class="barmsg" aria-live="polite"></span></div>`;
// lee lo escrito (sea como sea que lo haya armado el navegador) y devuelve texto simple + rangos
function leerRico(raiz) {
  const BLO = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE)$/, r = []; let t = "", pend = false, fresca = true;
  const pon = (s, m) => {
    if (pend) { t += "\n"; pend = false; } if (!s) return; fresca = false;
    if (m) { const u = r.at(-1); if (u && u[1] === t.length && u[2] === m) u[1] += s.length; else r.push([t.length, t.length + s.length, m]); }
    t += s;
  };
  const ultimo = n => { for (; n && n !== raiz && !BLO.test(n.nodeName); n = n.parentNode) if (n.nextSibling) return false; return true; };
  const ver = (n, b, i, u) => {
    if (n.nodeType === 3) return pon(n.data.replace(/\u00a0/g, " ").replace(/\r/g, ""), (b ? "b" : "") + (i ? "i" : "") + (u ? "u" : ""));
    if (n.nodeType !== 1 && n.nodeType !== 11) return;
    if (n.nodeName === "BR") { if (ultimo(n)) pon("", ""); else { pon("", ""); t += "\n"; } fresca = false; return; }
    const blo = n !== raiz && BLO.test(n.nodeName);
    if (blo) { if (pend || !fresca) t += "\n"; pend = false; fresca = true; }
    if (/^(B|STRONG)$/.test(n.nodeName)) b = true; if (/^(I|EM)$/.test(n.nodeName)) i = true; if (n.nodeName === "U") u = true;
    const e = n.style; if (e) { if (e.fontWeight) b = e.fontWeight === "bold" || parseInt(e.fontWeight) >= 600; if (e.fontStyle) i = e.fontStyle === "italic"; if (/underline/.test(e.textDecoration)) u = true; }
    n.childNodes.forEach(x => ver(x, b, i, u));
    if (blo) { pend = true; fresca = false; }
  };
  ver(raiz, false, false, false);
  return { t, r };
}
function recortar({ t, r }) { const a = t.length - t.trimStart().length, s = t.trim(); return { t: s, r: r.map(([x, y, m]) => [Math.max(0, x - a), Math.min(s.length, y - a), m]).filter(x => x[1] > x[0]) }; }
const selEn = el => { const s = getSelection(); return s.rangeCount && el.contains(s.anchorNode) && el.contains(s.focusNode) ? s.getRangeAt(0) : null; };
const medir = (el, n, o) => { const g = document.createRange(); g.setStart(el, 0); g.setEnd(n, o); return leerRico(g.cloneContents()).t.length; };
function punto(linea, k) {   // posición k dentro de una línea
  const w = document.createTreeWalker(linea, NodeFilter.SHOW_TEXT); let n, u = null;
  while ((n = w.nextNode())) { u = n; if (k <= n.length) return [n, k]; k -= n.length; }
  return u ? [u, u.length] : [linea, 0];
}
function cursorEn(el, a, b = a) {
  const pos = k => { let l = el.firstElementChild; while (l.nextElementSibling && k > l.textContent.length) { k -= l.textContent.length + 1; l = l.nextElementSibling; } return punto(l, k); };
  getSelection().setBaseAndExtent(...pos(a), ...pos(b));
}
// deja siempre una línea por <div>, para que las viñetas funcionen en todos los navegadores
function ordenar(el) {
  const bien = el.firstChild && [...el.childNodes].every(d => d.nodeName === "DIV" && !d.querySelector("div,p,ul,ol,li") && !d.textContent.includes("\n") && [...d.querySelectorAll("br")].every(b => !d.textContent && d.querySelectorAll("br").length === 1));
  if (bien) return;
  const g = selEn(el), a = g && medir(el, g.startContainer, g.startOffset), b = g && medir(el, g.endContainer, g.endOffset), { t, r } = leerRico(el);
  el.innerHTML = lineasRico(t, r); if (g) cursorEn(el, a, b);
}
const lineasSel = (el, g) => [...el.children].filter(d => g.intersectsNode(d) && (g.collapsed || !(g.endContainer === d && g.endOffset === 0 && d !== el.firstElementChild)));
function vinetas(el) {
  ordenar(el); const g = selEn(el); if (!g) return;
  const col = g.collapsed, ini = medir(el, g.startContainer, g.startOffset), s = getSelection();
  let ls = lineasSel(el, g); if (ls.length > 1) ls = ls.filter(l => l.textContent.trim()); if (!ls.length) return;
  const quitar = ls.every(l => l.textContent.startsWith("•")); let d = 0;
  for (const l of ls) {
    const tiene = l.textContent.startsWith("•");
    if (quitar) { const n = l.textContent.startsWith(VIN) ? 2 : 1; s.setBaseAndExtent(...punto(l, 0), ...punto(l, n)); document.execCommand("delete"); d -= n; }
    else if (!tiene) { s.collapse(...punto(l, 0)); document.execCommand("insertText", false, VIN); d += 2; }
  }
  if (col) cursorEn(el, Math.max(0, ini + d)); else { const x = ls[0], y = ls.at(-1); if (x.isConnected && y.isConnected) s.setBaseAndExtent(...punto(x, 0), ...punto(y, y.textContent.length)); }
}
const pegadoLimpio = t => t.replace(/\r\n?/g, "\n").replace(/^[ \t]*(?:[·•●▪◦‣§\uf0b7\uf0a7]|o(?=\t))[ \t\u00a0]*/gm, VIN).replace(/[\t\u00a0]/g, " ").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\s+$/g, "");
// conecta casillas y barras; alCambiar(el) se llama con cada cambio
function activarRico(alCambiar) {
  let ult = null;
  const casillas = [...document.querySelectorAll("[data-foco],[data-ind]")];
  const barraDe = el => el.closest("td").querySelector(".barra");
  casillas.forEach(el => {
    const multi = "foco" in el.dataset;
    el.oninput = e => { if (multi && !e.isComposing) ordenar(el); if (multi) el.classList.toggle("vacio", !el.textContent); alCambiar(el); };
    el.addEventListener("compositionend", () => { if (multi) { ordenar(el); alCambiar(el); } });
    el.onpaste = e => {
      e.preventDefault(); let t = pegadoLimpio(e.clipboardData.getData("text/plain")); if (!multi) t = t.replace(/^• /, "").replace(/\s*\n\s*(• )?/g, " ");
      if (t) document.execCommand("insertText", false, t);
    };
    el.ondragstart = el.ondrop = e => e.preventDefault();
    el.onkeydown = e => {
      if (e.key !== "Enter" || e.isComposing) return;
      if (!multi) { e.preventDefault(); el.blur(); return; }
      const g = selEn(el); if (!g || !g.collapsed || e.shiftKey) return;
      const l = [...el.children].find(d => d.contains(g.startContainer)); if (!l || !l.textContent.startsWith(VIN)) return;
      if (l.textContent.trim() === "•") { e.preventDefault(); getSelection().setBaseAndExtent(...punto(l, 0), ...punto(l, l.textContent.length)); document.execCommand("delete"); return; }
      if (medir(l, g.startContainer, g.startOffset) < 2) return;
      e.preventDefault(); document.execCommand("insertParagraph"); document.execCommand("insertText", false, VIN);
    };
  });
  document.onselectionchange = () => {
    const el = casillas.find(c => c.isConnected && selEn(c)); if (el) ult = { el, g: selEn(el).cloneRange() };
    document.querySelectorAll(".barra").forEach(b => { const mia = el && barraDe(el) === b;
      b.querySelectorAll("[data-f]").forEach(x => { const k = x.dataset.f, l = mia && k === "v" && [...el.children].find(d => d.contains(selEn(el).startContainer));
        x.setAttribute("aria-pressed", !!(mia && (k === "v" ? l && l.textContent.startsWith("•") : document.queryCommandState(MARCA[k])))); }); });
  };
  document.querySelectorAll(".barra").forEach(b => {
    const msg = b.querySelector(".barmsg"); b.onmousedown = e => e.preventDefault();   // no perder la selección
    b.querySelectorAll("[data-f]").forEach(x => { x.setAttribute("aria-pressed", "false"); x.onclick = () => {
      const td = b.closest("td"), k = x.dataset.f; let el = ult && td.contains(ult.el) ? ult.el : null; msg.textContent = "";
      if (!el) { el = td.querySelector("[data-foco]"); if (!el) { msg.textContent = "Primero selecciona con el mouse las palabras de un indicador."; return; } el.focus(); cursorEn(el, leerRico(el).t.length); }
      else if (!selEn(el)) { el.focus(); getSelection().removeAllRanges(); getSelection().addRange(ult.g); }
      if (k === "v") return vinetas(el);
      const solo = selEn(el)?.collapsed;
      document.execCommand("styleWithCSS", false, false); document.execCommand(MARCA[k]); document.onselectionchange();
      if (solo && document.queryCommandState(MARCA[k])) msg.textContent = "Lo que escribas ahora saldrá con este formato. Para cambiar algo ya escrito, selecciónalo primero.";
    }; });
  });
}

// con { hoja: planificación } no abre el editor: devuelve la hoja lista para imprimir (impresión de todo un curso)
async function vEditor(id) {
  const soloHoja = id?.hoja;
  if (!soloHoja) $app.innerHTML = `<p class="muted">Cargando planificación…</p>`;
  const [idx] = await Promise.all([cargarIndice(), cargarCursos(), cargarPlazos(), cargarCalendario()]);
  let p;
  if (id && typeof id === "string") {
    const { data, error } = await sb.from("planificaciones").select("*,perfiles!planificaciones_docente_id_fkey(nombre)").eq("id", id).single();
    if (error) throw error;
    p = data; await ponerNombres([p]);
  } else if (soloHoja) p = soloHoja;
  else {
    p = { id: null, docente_id: yo.id, perfiles: { nombre: yo.nombre }, asignatura_slug: "", nivel_slug: "", asignatura: "", letra: "A", curso: "", semestre: "Primer Semestre",
          unidad_n: "1", unidad_titulo: "", semanas: "", inicio: null, habilidades: HAB_DEF, dua: DUA_DEF, filas: [], curso_id: null, ...(id?.nuevo || {}) };
  }
  const puedeEditar = !soloHoja && !esDif() && (yo.rol === "utp" || p.docente_id === yo.id);
  const ro = puedeEditar ? "" : "disabled";
  let docentes = [];
  if (yo.rol === "utp" && !soloHoja) { const { data } = await sb.from("perfiles").select("id,nombre").order("nombre"); docentes = data || []; }
  const asignaturas = [...new Map(idx.filter(i => !SOLO_NIVELACION[i.nivel_slug]).map(i => [i.asignatura_slug, i.asignatura])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const nivelesTodos = a => idx.filter(i => i.asignatura_slug === a).map(i => i.nivel_slug).sort((x, y) => ORDEN.indexOf(x) - ORDEN.indexOf(y));
  const talleres = new Map();
  if (!soloHoja) { const { data } = await sb.from("planificaciones").select("asignatura_slug,asignatura").like("asignatura_slug", "taller-%"); (data || []).forEach(t => talleres.set(t.asignatura_slug, t.asignatura)); }
  if (esTaller(p.asignatura_slug)) talleres.set(p.asignatura_slug, p.asignatura);
  const nivelesDe = a => esTaller(a) ? NIVELES.map(n => n[0]) : [...new Set([...nivelesTodos(a).filter(k => !SOLO_NIVELACION[k]), ...Object.keys(PRESTADOS[a] || {})])].sort((x, y) => ORDEN.indexOf(x) - ORDEN.indexOf(y));
  let oas = p.asignatura_slug && p.nivel_slug ? await curriculo(p.asignatura_slug, p.nivel_slug) : [];
  let unis = p.asignatura_slug && p.nivel_slug ? await unidadesDe(p.asignatura_slug, p.nivel_slug) : [];
  const tituloDe = n => String(n) === "0" ? "Nivelación" : unis.find(u => String(u.numero) === String(n))?.titulo || "";
  // Unidad 0 (nivelación): OA de los niveles anteriores de la misma asignatura
  let previos = [];   // [{nivel_slug, oas}] del más cercano al más lejano
  const cargarPrevios = async () => {
    const pos = ORDEN.indexOf(p.nivel_slug === "3-4-medio" ? "3-medio" : p.nivel_slug);   // programas compartidos por 3° y 4° medio: se nivela con 6° básico a 2° medio
    const fuentes = prestado(p.asignatura_slug, p.nivel_slug);
    const niv = fuentes || (pos > 0 ? nivelesTodos(p.asignatura_slug).filter(k => { const i = ORDEN.indexOf(k); return i >= 0 && i < pos; }).reverse().map(n => ({ a: p.asignatura_slug, n })) : []);
    previos = await Promise.all(niv.map(async x => ({ nivel_slug: x.n, asignatura_slug: x.a, eje: x.eje, oas: (await curriculo(x.a, x.n)).filter(o => !x.eje || o.eje === x.eje) })));
  };
  const todos = () => oas.concat(...previos.map(x => x.oas));
  const asigNombre = a => idx.find(i => i.asignatura_slug === a)?.asignatura || a;
  const rotulo = x => x.asignatura_slug !== p.asignatura_slug ? `${asigNombre(x.asignatura_slug)} ${nivelNombre(x.nivel_slug)}${x.eje ? " · eje " + x.eje : ""}` : nivelNombre(x.nivel_slug);
  if (p.asignatura_slug && p.nivel_slug) await cargarPrevios();
  if (soloHoja) return hoja(new Set());
  if (!id?.length && !p.unidad_titulo) p.unidad_titulo = tituloDe(p.unidad_n);
  const cargarPrograma = async () => {
    oas = p.asignatura_slug && p.nivel_slug ? await curriculo(p.asignatura_slug, p.nivel_slug) : [];
    unis = p.asignatura_slug && p.nivel_slug ? await unidadesDe(p.asignatura_slug, p.nivel_slug) : [];
    await cargarPrevios();
    p.unidad_titulo = tituloDe(p.unidad_n);
  };
  let sucio = false, verPaci = 0;
  // planificar por nivel: una unidad para varios cursos del mismo nivel (comparten "grupo"); luego se ajusta cada curso
  const extras = new Set();   // cursos adicionales marcados al crear
  let hermanos = [];          // otras planificaciones del mismo grupo
  const cargarHermanos = async () => {
    hermanos = [];
    if (!p.id || !p.grupo) return;
    const { data } = await sb.from("planificaciones").select("id,curso,curso_id,entregado_en,retro_estado,filas").eq("grupo", p.grupo).neq("id", p.id).order("curso");
    hermanos = data || [];
  };
  await cargarHermanos();
  const nivelBox = () => {
    if (!puedeEditar || !p.nivel_slug) return "";
    if (!p.id) {
      const otros = cursosDe(p.nivel_slug).filter(c => c.id !== p.curso_id);
      if (!otros.length || !p.curso_id) return "";
      return `<div class="grupo noprint"><b>👥 ¿Haces esta misma unidad en otros cursos de ${esc(nivelNombre(p.nivel_slug))}?</b> Márcalos y se guardará igual para todos. Después podrás ajustar cada curso por separado.
        <div class="row" style="margin-top:6px;flex-wrap:wrap">${otros.map(c => `<label class="check" style="margin:0 12px 0 0"><input type="checkbox" data-extra="${esc(c.id)}" ${extras.has(c.id) ? "checked" : ""}> ${esc(nombreCurso(c))}</label>`).join("")}</div></div>`;
    }
    if (!hermanos.length) return "";
    return `<div class="grupo noprint"><b>👥 Esta unidad se planificó junto con: ${hermanos.map(h => esc(h.curso)).join(", ")}.</b>
      «Guardar» cambia solo este curso (${esc(p.curso)}). Si quieres pasar estos cambios a los demás cursos, usa el botón.
      <div style="margin-top:6px"><button id="bTodos">Guardar en todos los cursos (${hermanos.length + 1})</button></div></div>`;
  };
  const cachePaci = {};

  function dibujar() {
    const usados = new Set(p.filas.map(f => f.oa));
    $app.innerHTML = `
    <div class="card noprint"><div class="row">
      <button id="bVolver">← Volver</button>${btnSig()}<span style="flex:1"></span>
      ${p.id ? `<span class="pill ${estadoUnidad(p, parseInt(p.unidad_n)).cls}">${estadoUnidad(p, parseInt(p.unidad_n)).txt}</span>` : ""}
      ${plazos[parseInt(p.unidad_n)] ? `<span class="muted">Entrega: ${fechaCL(plazos[parseInt(p.unidad_n)])}</span>` : ""}
      ${puedeEditar ? `<button class="pri" id="bGuardar">Guardar</button>` : ""}
      ${puedeEditar && p.docente_id === yo.id ? `<button class="pri" id="bEnviar">${p.entregado_en ? "Reenviar a UTP" : "Enviar a UTP"}</button>` : ""}
      ${puedeEditar && p.id && cursosDe(p.nivel_slug).some(c => c.id !== p.curso_id) ? `<button id="bCopiar">Copiar a otros cursos</button>` : ""}
      <button id="bImprimir">Imprimir (horizontal)</button>
      ${puedeEditar && p.id ? `<button class="del" id="bBorrar">Eliminar</button>` : ""}
      <span id="msg" class="muted"></span></div>
      ${!puedeEditar ? `<p class="muted">Vista de solo lectura: esta planificación es de ${esc(p.perfiles?.nombre)}.</p>` : ""}
    </div>
    <div class="card noprint"><h2>Datos de la unidad</h2>
      <div class="grid g4">
        <div><label for="eAsig">Asignatura</label><select id="eAsig" ${ro}><option value="">Seleccione…</option>${asignaturas.map(([k, v]) => `<option value="${esc(k)}" ${p.asignatura_slug === k ? "selected" : ""}>${esc(v)}</option>`).join("")}
          ${talleres.size ? `<optgroup label="Talleres (asignaturas creadas)">${[...talleres].sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => `<option value="${esc(k)}" ${p.asignatura_slug === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</optgroup>` : ""}
          <option value="__nueva">+ Crear asignatura (taller)…</option></select></div>
        <div><label for="eNiv">Nivel</label><select id="eNiv" ${ro}><option value="">Seleccione…</option>${(p.asignatura_slug ? nivelesDe(p.asignatura_slug) : []).map(k => `<option value="${k}" ${p.nivel_slug === k ? "selected" : ""}>${nivelNombre(k)}</option>`).join("")}</select></div>
        <div><label for="eLet">Curso</label><select id="eLet" ${ro}>${cursosDe(p.nivel_slug).length
          ? `<option value="">Seleccione…</option>` + cursosDe(p.nivel_slug).map(c => `<option value="${esc(c.id)}" ${p.curso_id === c.id ? "selected" : ""}>${esc(nombreCurso(c))}</option>`).join("")
          : LETRAS.map(l => `<option value="L:${l}" ${!p.curso_id && p.letra === l ? "selected" : ""}>${p.nivel_slug ? esc(nivelNombre(p.nivel_slug)) + " " : ""}${l}</option>`).join("")}</select></div>
        <div><label for="eSem">Período / semestre</label><select id="eSem" ${ro}>${SEMESTRES.map(s => `<option ${p.semestre === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
        <div><label for="eUN">Unidad</label><select id="eUN" ${ro}>${esTaller(p.asignatura_slug) ? "" : `<option value="0" ${String(p.unidad_n) === "0" ? "selected" : ""}>Unidad 0 · Nivelación</option>`}${(unis.length ? unis : [1, 2, 3, 4].map(n => ({ numero: n }))).concat(unis.some(u => String(u.numero) === String(p.unidad_n)) || !p.unidad_n || !unis.length ? [] : [{ numero: p.unidad_n }])
          .map(u => `<option value="${esc(u.numero)}" ${String(u.numero) === String(p.unidad_n) ? "selected" : ""}>Unidad ${esc(u.numero)}</option>`).join("")}</select></div>
        <div style="grid-column:span 2"><label for="eUT">Título de la unidad <span class="muted" style="font-weight:400">(se completa según el programa)</span></label><input id="eUT" value="${esc(p.unidad_titulo)}" ${ro}></div>
        <div><label for="eSe">Duración (semanas)</label><input id="eSe" type="number" min="0" value="${esc(p.semanas)}" ${ro}></div>
        <div><label for="eIni">Fecha de inicio <span class="muted" style="font-weight:400">(opcional)</span></label><input id="eIni" type="date" min="${CAL_MIN}" max="${CAL_MAX}" value="${esc(p.inicio)}" ${ro}></div>
        ${yo.rol === "utp" ? `<div style="grid-column:span 2"><label for="eDoc">Docente responsable</label><select id="eDoc">${docentes.map(d => `<option value="${esc(d.id)}" ${d.id === p.docente_id ? "selected" : ""}>${esc(d.nombre)}</option>`).join("")}</select></div>` : ""}
      </div>
      <div id="avisoCal" class="avisocal noprint" aria-live="polite"></div>
      ${nivelBox()}
      <p class="muted noprint" id="semAyuda" style="margin:10px 0 0;font-size:13px"><b>Período / semestre:</b> cada planificación es <b>una unidad</b>, no el año completo. Marca cuándo enseñas esta unidad: <b>Primer Semestre</b> o <b>Segundo Semestre</b> según corresponda (si la unidad cruza ambos, marca el semestre en que comienza). Usa <b>Anual</b> solo si la unidad se trabaja durante todo el año, como puede pasar en un taller. Esta opción no cambia los OA, las horas ni la cobertura.</p>
    </div>
    <div id="paciBox"></div>
    ${retroCard()}
    <div class="card hoja-wrap"><div class="hoja">${hoja(usados)}</div></div>${BTN_CAL}`;
    enlazar(); pintarAviso();
    document.getElementById("bCal").onclick = botonCalendario(() => p.nivel_slug);
    const ver = ++verPaci;
    cajaPaci(p, async () => !sucio && p.id ? true : puedeEditar ? await guardar() : true, () => ver === verPaci, cachePaci);
  }

  // semanas con menos clases según la fecha de inicio y la duración
  function pintarAviso() {
    const el = document.getElementById("avisoCal");
    el.innerHTML = p.nivel_slug ? avisoSemanas(p) : ""; el.classList.toggle("lleno", !!(p.nivel_slug && p.inicio && parseFloat(p.semanas) > 0));
  }

  // las que siguen por revisar en la tarjeta de Seguimiento desde donde se abrió esta
  const siguientes = () => { if (!colaRevision || !p.id) return []; const l = colaRevision.ids, i = l.indexOf(p.id); return l.slice(i + 1).concat(l.slice(0, Math.max(i, 0))); };
  const btnSig = () => siguientes().length ? `<button data-sig>Siguiente por revisar (quedan ${siguientes().length}) →</button>` : "";
  function retroCard() {
    if (!p.id) return "";
    const esUtp = yo.rol === "utp";
    if (!esUtp && !p.retro_en) return "";
    const est = { "": "Sin estado", aprobada: "Aprobada", observada: "Con observaciones" };
    return `<div class="card noprint retro"><h2>Retroalimentación UTP</h2>
      ${p.entregado_en ? `<p class="muted">Enviada a UTP el ${new Date(p.entregado_en).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" })}.</p>` : `<p class="muted">El docente aún no la envía a UTP.</p>`}
      ${esUtp ? `<div class="grid g4"><div><label for="rEst">Estado</label><select id="rEst">${Object.entries(est).map(([k, t]) => `<option value="${k}" ${p.retro_estado === k ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
        <label for="rTxt">Comentarios para el docente</label><textarea id="rTxt" style="min-height:70px">${esc(p.retro)}</textarea>
        <p><button class="pri" id="bRetro">Guardar retroalimentación</button> ${btnSig()} <span id="rMsg" class="muted" role="status"></span></p>`
      : `<p><span class="pill ${p.retro_estado === "aprobada" ? "ok" : "warn"}">${est[p.retro_estado]}</span> <span class="muted">${new Date(p.retro_en).toLocaleDateString("es-CL")}</span></p>
        <div class="foco-print">${esc(p.retro) || "<span class='muted'>Sin comentarios.</span>"}</div>
        ${p.retro_estado === "observada" ? `<p class="muted">Corrige lo indicado y presiona «Reenviar a UTP».</p>` : ""}`}</div>`;
  }

  function hoja(usados) {
    return `
    <div class="enc0"><img src="logo.png" alt=""><div><div class="titulo">PLANIFICACIÓN DE UNIDAD 2027</div>
    <div class="sub">LICEO POLIVALENTE NAHUELBUTA DE CONTULMO | UNIDAD TÉCNICO-PEDAGÓGICA</div></div><img src="logo.png" alt="" style="visibility:hidden"></div>
    <div class="prop"><b>Propósito:</b> ${PROPOSITO}</div>
    <table class="enc"><tr>
      <td><b>ASIGNATURA:</b> ${esc(p.asignatura)}</td><td><b>CURSO:</b> ${esc(p.curso)}</td><td><b>DOCENTE:</b> ${esc(p.perfiles?.nombre)}</td><td><b>PERÍODO / SEMESTRE:</b> ${esc(p.semestre)}</td></tr>
      <tr><td colspan="2"><b>UNIDAD N.° / TÍTULO:</b> ${esc(p.unidad_n)}${p.unidad_titulo ? ": " + esc(p.unidad_titulo) : ""}</td>
      <td colspan="2"><b>DURACIÓN ESTIMADA / TOTAL DE HORAS PEDAGÓGICAS:</b> ${p.semanas ? esc(p.semanas) + " semanas / " : ""}<span id="totH">${sumaHoras(p.filas)}</span> horas pedagógicas</td></tr>
      <tr><td colspan="4"><b>HABILIDADES GENÉRICAS:</b> ${puedeEditar ? `<input id="eHab" class="screen-only" value="${esc(p.habilidades)}" style="width:80%"><span class="print-only" style="display:none">${esc(p.habilidades)}</span>` : esc(p.habilidades)}</td></tr>
    </table>
    <table class="plan" style="margin-top:6px">
      <colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup>
      <thead><tr>
        <th>OBJETIVO DE APRENDIZAJE (OA)<small>(N.º y formulación oficial)</small></th>
        <th>INDICADORES DE EVALUACIÓN<small>(Indicadores del OA que permiten verificar el logro)</small></th>
        <th>ACTIVIDADES PRINCIPALES Y EVALUACIÓN<small>(Experiencias claves de aprendizajes y tipos / ejemplos de evaluación)</small></th>
        <th>HORAS PEDAG.</th></tr></thead>
      <tbody>
      ${p.filas.map((f, i) => fila(f, i, usados)).join("")}
      ${puedeEditar ? `<tr class="noprint"><td colspan="4">${esTaller(p.asignatura_slug) ? "" : `<button id="bFila" ${todos().length ? "" : "disabled"}>+ Agregar OA</button> `}<button id="bPropio" ${p.asignatura_slug && p.nivel_slug ? "" : "disabled"} title="Objetivo redactado por el docente, fuera del programa de estudio">+ Objetivo propio</button> <span class="muted">${esTaller(p.asignatura_slug) ? (p.nivel_slug ? "Taller sin programa: redacta tus objetivos y sus indicadores con «+ Objetivo propio»." : "Elige el nivel del taller.") : !todos().length ? "Primero elige asignatura y nivel." : prestado(p.asignatura_slug, p.nivel_slug) ? `${esc(p.asignatura)} ${esc(nivelNombre(p.nivel_slug))} usa ${esc(PRESTADO_TXT[p.asignatura_slug] || "OA de otros niveles")}: elige los que trabajarás en esta unidad.` : !oas.length ? "Primero elige asignatura y nivel." : String(p.unidad_n) === "0" ? (previos.length ? "Unidad 0: elige OA de niveles anteriores que no se alcanzaron a ver." : "Unidad 0: este nivel no tiene niveles anteriores cargados en la plataforma; puedes usar OA del nivel actual.") : "Agrega los OA en el orden en que los trabajarás."}</span></td></tr>` : ""}
      <tr class="dua"><td colspan="4"><b>DUA y Codocencia PIE (Decreto 83):</b>
        ${puedeEditar ? `<textarea id="eDua" class="screen-only" style="min-height:50px">${esc(p.dua)}</textarea><span class="print-only" style="display:none">${esc(p.dua)}</span>` : esc(p.dua)}</td></tr>
      </tbody></table>`;
  }

  function filaPropia(f, i) {
    const num = p.filas.slice(0, i + 1).filter(x => x.propio).length, inds = f.ind || [];
    return `<tr class="propio">
      <td><div class="oa-cod">OP ${num} <span class="pill propio">Objetivo propio</span></div>
        ${puedeEditar ? `<textarea class="screen-only" data-ptxt="${i}" placeholder="Redacta el objetivo: verbo + contenido + contexto…" style="min-height:70px">${esc(f.texto)}</textarea><div class="oa-txt print-only" style="display:none">${esc(f.texto)}</div>` : `<div class="oa-txt">${esc(f.texto)}</div>`}
        <label class="check"><input type="checkbox" data-ok="${i}" ${f.abordado ? "checked" : ""} ${puedeEditar ? "" : "disabled"}> Objetivo abordado</label>
        ${puedeEditar ? `<div class="editbar"><button class="mini" data-up="${i}" aria-label="Subir">↑</button><button class="mini" data-down="${i}" aria-label="Bajar">↓</button><button class="mini del" data-rm="${i}">Quitar</button></div>` : ""}
      </td>
      <td>${puedeEditar
        ? `${inds.length ? barra(false) : ""}<ul class="ind">${inds.map((x, j) => `<li><span class="indtxt" contenteditable="true" spellcheck="true" data-ind="${i}:${j}" title="Clic para editar">${conFormato(f, x)}</span><button class="xind noprint" data-xind="${i}:${j}" title="Quitar este indicador" aria-label="Quitar indicador">✕</button></li>`).join("")}</ul>
          ${!inds.length ? `<span class="muted noprint">Escribe los indicadores de este objetivo con «+ Indicador».</span>` : ""}
          <div class="indbar noprint"><button class="mini" data-addind="${i}">+ Indicador</button></div>`
        : inds.length ? `<ul class="ind">${inds.map(x => `<li>${conFormato(f, x)}</li>`).join("")}</ul>` : `<span class="muted">Sin indicadores.</span>`}</td>
      <td>${puedeEditar ? `${barra(true)}${editorRico(f, i)}<div class="foco-print print-only" style="display:none">${conFormato(f, f.foco)}</div>` : `<div class="foco-print">${conFormato(f, f.foco)}</div>`}</td>
      <td class="horas">${puedeEditar ? `<input type="number" min="0" step="1" data-h="${i}" value="${esc(f.horas)}" style="text-align:center" class="screen-only" aria-label="Horas"><div class="print-only" style="display:none">${f.horas ? esc(f.horas) + " hrs." : ""}</div>` : (f.horas ? esc(f.horas) + " hrs." : "")}</td>
    </tr>`;
  }

  function fila(f, i, usados) {
    if (f.propio) return filaPropia(f, i);
    const oa = todos().find(o => o.codigo === f.oa);
    const ajeno = oa && (oa.nivel_slug !== p.nivel_slug || oa.asignatura_slug !== p.asignatura_slug);
    const inds = f.ind ?? oa?.indicadores ?? [];
    const opt = o => `<option value="${esc(o.codigo)}" ${o.codigo === f.oa ? "selected" : ""} ${usados.has(o.codigo) && o.codigo !== f.oa ? "disabled" : ""}>${esc(corto(o.codigo))} – ${esc(o.texto.split("\n")[0].slice(0, 80))}${o.texto.length > 80 ? "…" : ""}</option>`;
    // OA de la unidad elegida primero (un OA puede pertenecer a varias unidades), luego el resto del programa
    const un = parseInt(p.unidad_n), tieneU = o => Array.isArray(o.unidades) && o.unidades.length;
    const deEsta = oas.filter(o => tieneU(o) && o.unidades.includes(un));
    const otros = oas.filter(o => tieneU(o) && !o.unidades.includes(un));
    const sinU = oas.filter(o => !tieneU(o));
    const etU = o => tieneU(o) ? ` (U${o.unidades.join(", U")})` : "";
    const optU = o => opt(o).replace("</option>", `${esc(etU(o))}</option>`);
    const opciones = (un === 0 || prestado(p.asignatura_slug, p.nivel_slug)) && !oas.length
      ? previos.filter(x => x.oas.length).map(x => `<optgroup label="OA de ${esc(rotulo(x))}">${x.oas.map(optU).join("")}</optgroup>`).join("")
      : un === 0
      ? previos.map(x => `<optgroup label="▶ OA de ${esc(rotulo(x))}">${x.oas.map(optU).join("")}</optgroup>`).join("")
        + `<optgroup label="OA de ${esc(nivelNombre(p.nivel_slug))} (este nivel)">${oas.map(optU).join("")}</optgroup>`
      : (deEsta.length || otros.length)
      ? (deEsta.length ? `<optgroup label="▶ Unidad ${un}${tituloDe(un) ? " · " + esc(tituloDe(un)) : ""} (${deEsta.length} OA)">${deEsta.map(opt).join("")}</optgroup>` : "")
        + (otros.length ? `<optgroup label="Otros OA del programa">${otros.map(optU).join("")}</optgroup>` : "")
        + (sinU.length ? `<optgroup label="OA sin unidad asignada en el programa">${sinU.map(opt).join("")}</optgroup>` : "")
      : oas.map(opt).join("");
    return `<tr>
      <td>${puedeEditar ? `<select class="oaselect screen-only" data-oa="${i}" aria-label="Objetivo de aprendizaje"><option value="">Seleccione OA…</option>${opciones}</select>` : ""}
        ${oa ? `<div class="oa-cod">${esc(corto(oa.codigo))}${ajeno ? ` <span class="pill info">${esc(rotulo({ asignatura_slug: oa.asignatura_slug, nivel_slug: oa.nivel_slug }))}</span>` : ""}${oa.unidades?.length ? ` <span class="muted" style="font-weight:400">· U${oa.unidades.join(", U")}</span>` : ""}${oa.eje ? ` <span class="muted" style="font-weight:400">· ${esc(oa.eje)}</span>` : ""}</div><div class="oa-txt">${esc(oa.texto)}</div>` : (f.oa ? `<div class="oa-cod">${esc(f.oa)}</div>` : "")}
        <label class="check"><input type="checkbox" data-ok="${i}" ${f.abordado ? "checked" : ""} ${puedeEditar ? "" : "disabled"}> OA abordado</label>
        ${puedeEditar ? `<div class="editbar"><button class="mini" data-up="${i}" aria-label="Subir">↑</button><button class="mini" data-down="${i}" aria-label="Bajar">↓</button><button class="mini del" data-rm="${i}">Quitar</button></div>` : ""}
      </td>
      <td>${!oa ? "" : puedeEditar
        ? `${inds.length ? barra(false) : ""}<ul class="ind">${inds.map((x, j) => `<li><span class="indtxt" contenteditable="true" spellcheck="true" data-ind="${i}:${j}" title="Clic para editar">${conFormato(f, x)}</span><button class="xind noprint" data-xind="${i}:${j}" title="Quitar este indicador" aria-label="Quitar indicador">✕</button></li>`).join("")}</ul>
          ${!inds.length ? `<span class="muted noprint">${oa.indicadores?.length ? "Quitaste todos los indicadores." : "El programa no trae indicadores para este OA."}</span>` : ""}
          <div class="indbar noprint"><button class="mini" data-addind="${i}">+ Indicador</button>${f.ind ? `<button class="mini" data-resind="${i}" title="Volver a los indicadores del programa">Restaurar originales</button>` : ""}</div>`
        : inds.length ? `<ul class="ind">${inds.map(x => `<li>${conFormato(f, x)}</li>`).join("")}</ul>` : `<span class="muted">Sin indicadores.</span>`}</td>
      <td>${puedeEditar ? `${barra(true)}${editorRico(f, i)}<div class="foco-print print-only" style="display:none">${conFormato(f, f.foco)}</div>` : `<div class="foco-print">${conFormato(f, f.foco)}</div>`}</td>
      <td class="horas">${puedeEditar ? `<input type="number" min="0" step="1" data-h="${i}" value="${esc(f.horas)}" style="text-align:center" class="screen-only" aria-label="Horas"><div class="print-only" style="display:none">${f.horas ? esc(f.horas) + " hrs." : ""}</div>` : (f.horas ? esc(f.horas) + " hrs." : "")}</td>
    </tr>`;
  }

  function leer() {
    if (!puedeEditar) return;
    const c = cursosCache.find(x => x.id === eLet.value);
    if (c) { p.curso_id = c.id; p.letra = null; p.curso = nombreCurso(c); }
    else { p.curso_id = null; p.letra = eLet.value.startsWith("L:") ? eLet.value.slice(2) : ""; p.curso = p.nivel_slug && p.letra ? nivelNombre(p.nivel_slug) + " " + p.letra : ""; }
    p.semestre = eSem.value; p.unidad_n = eUN.value; p.unidad_titulo = eUT.value; p.semanas = eSe.value; p.inicio = eIni.value || null;
    const h = document.getElementById("eHab"), d = document.getElementById("eDua"), doc = document.getElementById("eDoc");
    if (h) p.habilidades = h.value; if (d) p.dua = d.value;
    if (doc) { p.docente_id = doc.value; p.perfiles = { nombre: doc.selectedOptions[0].textContent }; }
  }

  async function guardar() {
    leer();
    const msg = document.getElementById("msg");
    if (!p.asignatura_slug || !p.nivel_slug) { msg.textContent = "Elige asignatura y nivel."; return false; }
    if (!p.curso) { msg.textContent = "Elige el curso."; return false; }
    const fila = { docente_id: p.docente_id, asignatura_slug: p.asignatura_slug, nivel_slug: p.nivel_slug, asignatura: p.asignatura, letra: p.letra, curso_id: p.curso_id, curso: p.curso,
      semestre: p.semestre, unidad_n: p.unidad_n, unidad_titulo: p.unidad_titulo, semanas: p.semanas, inicio: p.inicio || null, habilidades: p.habilidades, dua: p.dua, filas: p.filas };
    const otrosCursos = !p.id ? [...extras].filter(id => id !== p.curso_id && cursosDe(p.nivel_slug).some(c => c.id === id)) : [];
    if (otrosCursos.length && !p.grupo) p.grupo = crypto.randomUUID();
    if (p.grupo) fila.grupo = p.grupo;
    msg.textContent = "Guardando…";
    const r = p.id ? await sb.from("planificaciones").update(fila).eq("id", p.id).select("id").single()
                   : await sb.from("planificaciones").insert(fila).select("id").single();
    if (r.error) { msg.textContent = "Error al guardar: " + r.error.message; return false; }
    const nuevo = !p.id; p.id = r.data.id; sucio = false; if (p.docente_id === yo.id) abrirNivel(nivelDePlan(p));
    let extraMsg = "";
    if (nuevo && otrosCursos.length) {
      const { data: ya } = await sb.from("planificaciones").select("curso_id").eq("docente_id", p.docente_id).eq("asignatura_slug", p.asignatura_slug).eq("unidad_n", String(p.unidad_n)).in("curso_id", otrosCursos);
      const existen = new Set((ya || []).map(x => x.curso_id)), hechos = [], saltados = [];
      for (const cid of otrosCursos) {
        const c = cursosCache.find(x => x.id === cid);
        if (existen.has(cid)) { saltados.push(nombreCurso(c)); continue; }
        const { error } = await sb.from("planificaciones").insert({ ...fila, letra: null, curso_id: cid, curso: nombreCurso(c), filas: p.filas.map(f => ({ ...f, abordado: false, abordado_en: null })) });
        if (error) { saltados.push(nombreCurso(c) + " (error)"); continue; }
        hechos.push(nombreCurso(c));
      }
      extras.clear(); await cargarHermanos();
      extraMsg = (hechos.length ? " También quedó en: " + hechos.join(", ") + "." : "") + (saltados.length ? " No se creó en " + saltados.join(", ") + " porque ya tenía esta unidad." : "");
    }
    if (nuevo) dibujar();
    document.getElementById("msg").textContent = "Guardado ✓ " + new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }) + extraMsg;
    return true;
  }

  function enlazar() {
    const marcar = () => { sucio = true; const m = document.getElementById("msg"); if (m) m.textContent = "Cambios sin guardar"; };
    bVolver.onclick = async () => { if (sucio && !(await confirmar("Hay cambios sin guardar. ¿Salir de todos modos?"))) return; render(); };
    bImprimir.onclick = () => { leer(); dibujar(); setTimeout(() => window.print(), 80); };
    if (!puedeEditar) return;
    bGuardar.onclick = guardar;
    const bE = document.getElementById("bEnviar");
    if (bE) bE.onclick = async () => {
      if (!p.filas.some(f => f.oa || (f.propio && f.texto?.trim()))) { document.getElementById("msg").textContent = "Agrega al menos un OA antes de enviar."; return; }
      if (!(await guardar())) return;
      const ahora = new Date().toISOString();
      const { error } = await sb.from("planificaciones").update({ entregado_en: ahora }).eq("id", p.id);
      if (error) { document.getElementById("msg").textContent = "Error al enviar: " + error.message; return; }
      p.entregado_en = ahora; dibujar(); document.getElementById("msg").textContent = "Enviada a UTP ✓";
    };
    const bC = document.getElementById("bCopiar");
    if (bC) bC.onclick = async () => {
      if (sucio && !(await guardar())) return;
      const otros = cursosDe(p.nivel_slug).filter(c => c.id !== p.curso_id);
      $modal.innerHTML = `<div class="card"><h2>Copiar a otros cursos</h2>
        <p class="muted">Se crea una copia de esta unidad (OA, foco, horas, habilidades y DUA) en cada curso marcado, como borrador y sin OA abordados.</p>
        ${otros.map(c => `<label class="check" style="display:block;margin:6px 0"><input type="checkbox" value="${esc(c.id)}"> ${esc(nombreCurso(c))}</label>`).join("")}
        <div class="row"><button class="pri" id="mCop">Copiar</button><button id="mNo">Cancelar</button></div><p id="mMsg" class="muted"></p></div>`;
      $modal.classList.remove("hidden");
      const cerrar = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; };
      document.getElementById("mNo").onclick = cerrar;
      document.getElementById("mCop").onclick = async () => {
        const ids = [...$modal.querySelectorAll("input:checked")].map(i => i.value), mMsg = document.getElementById("mMsg");
        if (!ids.length) { mMsg.textContent = "Marca al menos un curso."; return; }
        const { data: ya } = await sb.from("planificaciones").select("curso_id").eq("docente_id", p.docente_id).eq("asignatura_slug", p.asignatura_slug).eq("unidad_n", String(p.unidad_n)).in("curso_id", ids);
        const existen = new Set((ya || []).map(r => r.curso_id)), hechos = [], saltados = [];
        if (!p.grupo) { p.grupo = crypto.randomUUID(); await sb.from("planificaciones").update({ grupo: p.grupo }).eq("id", p.id); }
        for (const cid of ids) {
          const c = cursosCache.find(x => x.id === cid);
          if (existen.has(cid)) { saltados.push(nombreCurso(c)); continue; }
          const { error } = await sb.from("planificaciones").insert({ docente_id: p.docente_id, asignatura_slug: p.asignatura_slug, nivel_slug: p.nivel_slug, asignatura: p.asignatura,
            letra: null, curso_id: cid, curso: nombreCurso(c), semestre: p.semestre, unidad_n: p.unidad_n, unidad_titulo: p.unidad_titulo, semanas: p.semanas, inicio: p.inicio || null,
            habilidades: p.habilidades, dua: p.dua, grupo: p.grupo, filas: p.filas.map(f => ({ ...f, abordado: false, abordado_en: null })) });
          if (error) { mMsg.textContent = "Error en " + nombreCurso(c) + ": " + error.message; return; }
          hechos.push(nombreCurso(c));
        }
        cerrar(); await cargarHermanos(); dibujar();
        document.getElementById("msg").textContent = (hechos.length ? "Copiada a: " + hechos.join(", ") + ". " : "") + (saltados.length ? "No se copió a " + saltados.join(", ") + " porque ya tiene esta unidad." : "");
      };
    };
    const bR = document.getElementById("bRetro");
    if (bR) bR.onclick = async () => {
      const cambios = { retro: rTxt.value, retro_estado: rEst.value, retro_en: new Date().toISOString(), retro_por: yo.id };
      const { error } = await sb.from("planificaciones").update(cambios).eq("id", p.id);
      if (error) { rMsg.textContent = error.message; return; }
      const enCola = colaRevision?.ids.includes(p.id);
      Object.assign(p, cambios);
      if (enCola && estadoUnidad(p, parseInt(p.unidad_n)).k !== "enviada") colaRevision.revisada = p.id;
      dibujar(); document.getElementById("msg").textContent = "Retroalimentación guardada ✓";
      document.getElementById("rMsg").textContent = "Guardada ✓" + (enCola && colaRevision.revisada === p.id && !siguientes().length ? ` No queda nada más por revisar de ${colaRevision.de}.` : "");
    };
    document.querySelectorAll("[data-sig]").forEach(b => b.onclick = async () => {
      if ((sucio || rTxt.value !== (p.retro || "") || rEst.value !== (p.retro_estado || "")) && !(await confirmar("Hay cambios sin guardar. ¿Pasar a la siguiente de todos modos?"))) return;
      const sig = siguientes()[0];
      if (colaRevision.revisada === p.id) colaRevision.ids = colaRevision.ids.filter(x => x !== p.id);
      sucio = false; await render("editar", sig); window.scrollTo(0, 0);
    });
    const bB = document.getElementById("bBorrar");
    if (bB) bB.onclick = async () => { if (await confirmar("¿Eliminar esta planificación? No se puede deshacer.")) { const { error } = await sb.from("planificaciones").delete().eq("id", p.id); if (error) { msg.textContent = error.message; return; } render(); } };
    eAsig.onchange = async () => {
      if (p.filas.length && !(await confirmar("Cambiar la asignatura borrará los OA seleccionados. ¿Continuar?"))) { eAsig.value = p.asignatura_slug; return; }
      let nombre = null;
      if (eAsig.value === "__nueva") {
        nombre = await pedirTexto("Crear asignatura (taller)", "Para talleres de libre elección (JEC) u otras asignaturas sin programa de estudio. Escribe el nombre, por ejemplo «Taller de Robótica». Luego elige el nivel (7° básico a 4° medio) y agrega tus objetivos con «+ Objetivo propio».");
        if (!nombre) { eAsig.value = p.asignatura_slug; return; }
        talleres.set(slugTaller(nombre), nombre);
      }
      leer(); p.asignatura_slug = nombre ? slugTaller(nombre) : eAsig.value; p.asignatura = nombre || (eAsig.value ? eAsig.selectedOptions[0].textContent : "");
      if (esTaller(p.asignatura_slug) && String(p.unidad_n) === "0") p.unidad_n = "1";
      const nv = nivelesDe(p.asignatura_slug), antes = p.nivel_slug; p.nivel_slug = nv.includes(p.nivel_slug) ? p.nivel_slug : (nv.length === 1 ? nv[0] : "");
      if (p.nivel_slug !== antes) { p.curso_id = null; p.curso = ""; }
      p.filas = []; await cargarPrograma(); sucio = true; dibujar();
    };
    eNiv.onchange = async () => {
      if (p.filas.length && !(await confirmar("Cambiar el nivel borrará los OA seleccionados. ¿Continuar?"))) { eNiv.value = p.nivel_slug; return; }
      leer(); p.nivel_slug = eNiv.value; p.filas = []; p.curso_id = null; p.curso = ""; await cargarPrograma(); sucio = true; dibujar();
    };
    [eLet, eSem].forEach(el => el.onchange = () => { leer(); sucio = true; dibujar(); });
    document.querySelectorAll("[data-extra]").forEach(c => c.onchange = () => { if (c.checked) extras.add(c.dataset.extra); else extras.delete(c.dataset.extra); marcar(); });
    const bT = document.getElementById("bTodos");
    if (bT) bT.onclick = async () => {
      if (!(await guardar())) return;
      const enviadas = hermanos.filter(h => h.entregado_en || h.retro_estado);
      if (!(await confirmar(`Se copiará lo de ${p.curso} (OA, indicadores, actividades, horas, título, habilidades y DUA) a: ${hermanos.map(h => h.curso).join(", ")}. Lo que hayas ajustado solo en esos cursos se reemplazará. Se conservan los OA marcados como abordados de cada curso.${enviadas.length ? ` Ojo: ${enviadas.map(h => h.curso).join(", ")} ya se envió a UTP.` : ""} ¿Continuar?`))) return;
      const clave = f => f.oa || "P:" + (f.texto || "");
      const msgEl = document.getElementById("msg"), malos = [];
      for (const h of hermanos) {
        const ab = new Map((h.filas || []).filter(f => f.abordado).map(f => [clave(f), f.abordado_en]));
        const filas = p.filas.map(f => ({ ...f, abordado: ab.has(clave(f)), abordado_en: ab.get(clave(f)) || null }));
        const { error } = await sb.from("planificaciones").update({ semestre: p.semestre, unidad_titulo: p.unidad_titulo, semanas: p.semanas, inicio: p.inicio || null, habilidades: p.habilidades, dua: p.dua, filas }).eq("id", h.id);
        if (error) malos.push(h.curso);
      }
      await cargarHermanos();
      msgEl.textContent = malos.length ? "No se pudo actualizar: " + malos.join(", ") : "Guardado en todos los cursos ✓ (" + [p.curso, ...hermanos.map(h => h.curso)].join(", ") + ")";
    };
    eUN.onchange = () => { const antes = tituloDe(p.unidad_n); leer(); if (!p.unidad_titulo || p.unidad_titulo === antes) p.unidad_titulo = tituloDe(p.unidad_n); sucio = true; dibujar(); };
    eUT.oninput = marcar;
    [eSe, eIni].forEach(el => el.oninput = () => { p.semanas = eSe.value; p.inicio = eIni.value || null; marcar(); pintarAviso(); });
    const doc = document.getElementById("eDoc"); if (doc) doc.onchange = () => { leer(); sucio = true; dibujar(); };
    ["eHab", "eDua"].forEach(i => { const el = document.getElementById(i); if (el) el.oninput = marcar; });
    const bF = document.getElementById("bFila");
    if (bF) bF.onclick = () => { leer(); p.filas.push({ oa: "", foco: "", horas: "", abordado: false }); sucio = true; dibujar(); };
    // objetivo propio: redactado por el docente, queda solo en esta planificación y no cuenta en la cobertura curricular
    const bP = document.getElementById("bPropio");
    if (bP) bP.onclick = () => { leer(); p.filas.push({ oa: "", propio: true, texto: "", ind: [], foco: "", horas: "", abordado: false }); sucio = true; dibujar();
      const t = document.querySelector(`[data-ptxt="${p.filas.length - 1}"]`); if (t) t.focus(); };
    document.querySelectorAll("[data-ptxt]").forEach(t => t.oninput = () => { p.filas[+t.dataset.ptxt].texto = t.value; marcar(); });
    document.querySelectorAll("[data-oa]").forEach(s => s.onchange = () => { leer(); const f = p.filas[+s.dataset.oa], o = todos().find(x => x.codigo === s.value);
      const rs = rangos(f, f.foco || ""); f.oa = s.value; delete f.ind; delete f.fmt; if (rs.length) f.fmt = { [f.foco]: rs }; if (o && o.nivel_slug !== p.nivel_slug) f.nivel = o.nivel_slug; else delete f.nivel; sucio = true; dibujar(); });
    // indicadores: el docente puede editarlos, quitarlos o agregar (solo en su planificación; f.ind guarda su lista)
    const indsDe = i => { const f = p.filas[i]; if (!f.ind) f.ind = [...(todos().find(o => o.codigo === f.oa)?.indicadores || [])]; return f.ind; };
    const ij = s => s.split(":").map(Number);
    // texto simple en f.ind / f.foco y formato aparte en f.fmt, siempre leídos juntos desde la fila
    const anotar = i => {
      const f = p.filas[i], fmt = {}, guarda = x => { if (x.r.length) fmt[x.t] = x.r; return x.t; };
      document.querySelectorAll(`[data-ind^="${i}:"]`).forEach(el => { const t = guarda(recortar(leerRico(el))); if (f.ind) f.ind[ij(el.dataset.ind)[1]] = t; });
      const c = document.querySelector(`[data-foco="${i}"]`); if (c) f.foco = guarda(leerRico(c));
      if (Object.keys(fmt).length) f.fmt = fmt; else delete f.fmt;
    };
    activarRico(el => { const i = +(el.dataset.foco ?? ij(el.dataset.ind)[0]); if (el.dataset.ind) indsDe(i); anotar(i); marcar(); });
    document.querySelectorAll("[data-ind]").forEach(el => el.onblur = () => { const [i, j] = ij(el.dataset.ind), f = p.filas[i]; if (f.ind && !f.ind[j]?.trim()) { f.ind.splice(j, 1); dibujar(); } });
    document.querySelectorAll("[data-xind]").forEach(b => b.onclick = () => { leer(); const [i, j] = ij(b.dataset.xind); indsDe(i).splice(j, 1); sucio = true; dibujar(); });
    document.querySelectorAll("[data-addind]").forEach(b => b.onclick = () => { leer(); const i = +b.dataset.addind, l = indsDe(i); l.push(""); sucio = true; dibujar();
      const el = document.querySelector(`[data-ind="${i}:${l.length - 1}"]`); if (el) el.focus(); });
    document.querySelectorAll("[data-resind]").forEach(b => b.onclick = async () => { if (!(await confirmar("¿Volver a los indicadores originales del programa? Se perderán tus cambios en esta fila."))) return; leer(); const f = p.filas[+b.dataset.resind], rs = rangos(f, f.foco || ""); delete f.ind; delete f.fmt; if (rs.length) f.fmt = { [f.foco]: rs }; sucio = true; dibujar(); });
    document.querySelectorAll("[data-h]").forEach(t => t.oninput = () => { p.filas[+t.dataset.h].horas = t.value; totH.textContent = sumaHoras(p.filas); marcar(); });
    document.querySelectorAll("[data-ok]").forEach(t => t.onchange = async () => {
      const f = p.filas[+t.dataset.ok]; f.abordado = t.checked; f.abordado_en = t.checked ? new Date().toISOString() : null;
      if (p.id) await guardar(); else marcar();
    });
    document.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { leer(); p.filas.splice(+b.dataset.rm, 1); sucio = true; dibujar(); });
    const mover = (i, d) => { const j = i + d; if (j < 0 || j >= p.filas.length) return; leer(); [p.filas[i], p.filas[j]] = [p.filas[j], p.filas[i]]; sucio = true; dibujar(); };
    document.querySelectorAll("[data-up]").forEach(b => b.onclick = () => mover(+b.dataset.up, -1));
    document.querySelectorAll("[data-down]").forEach(b => b.onclick = () => mover(+b.dataset.down, 1));
  }
  window.onbeforeunload = () => sucio ? true : undefined;
  dibujar();
}

// ---------- calendario ----------
// Feriados legales 2027 (leyes 2.977, 19.668, 20.148, 20.299, 20.983 y 21.357). Las demás fechas las administra UTP (tabla "calendario").
const FERIADOS = {
  "2027-01-01": "Año Nuevo", "2027-03-26": "Viernes Santo", "2027-03-27": "Sábado Santo", "2027-05-01": "Día del Trabajo",
  "2027-05-21": "Día de las Glorias Navales", "2027-06-21": "Día de los Pueblos Indígenas", "2027-06-28": "San Pedro y San Pablo",
  "2027-07-16": "Virgen del Carmen", "2027-08-15": "Asunción de la Virgen", "2027-09-17": "Feriado de Fiestas Patrias",
  "2027-09-18": "Independencia Nacional", "2027-09-19": "Glorias del Ejército", "2027-10-11": "Encuentro de Dos Mundos",
  "2027-10-31": "Iglesias Evangélicas y Protestantes", "2027-11-01": "Todos los Santos", "2027-12-08": "Inmaculada Concepción", "2027-12-25": "Navidad" };
const CAL_TIPOS = { receso: "Receso o vacaciones", actividad: "Actividad del liceo", evaluacion: "Evaluación", reunion: "Reunión o jornada docente", inicio: "Inicio de clases", termino: "Último día de clases" };
const CAL_MIN = "2027-01-01", CAL_MAX = "2027-12-31";
const isoDe = d => d.toLocaleDateString("sv-SE");
const diaDe = iso => new Date(iso + "T12:00:00");
const masDias = (iso, n) => { const d = diaDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
const lunesDe = iso => masDias(iso, -((diaDe(iso).getDay() + 6) % 7));
const finde = iso => [0, 6].includes(diaDe(iso).getDay());
const fechaLarga = (iso, op) => diaDe(iso).toLocaleDateString("es-CL", op || { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
const rangoCL = (a, b) => a === b ? fechaLarga(a) : `${a.slice(0, 7) === b.slice(0, 7) ? +a.slice(8) : fechaLarga(a, { day: "numeric", month: "long" })} al ${fechaLarga(b, { day: "numeric", month: "long" })}`;
let fechasCal = null, calFalla = false;
async function cargarCalendario(forzar) {
  if (fechasCal && !forzar) return fechasCal;
  const { data, error } = await sb.from("calendario").select("*").order("desde");
  calFalla = !!error;               // si falla, igual se muestran los feriados y se puede seguir planificando
  if (error) { console.error(error); return []; }
  fechasCal = data; return data;
}
const paraNivel = (e, niv) => !niv || !e.nivel_slug || e.nivel_slug === niv || (niv === "3-4-medio" && ["3-medio", "4-medio"].includes(e.nivel_slug));
// todo lo que ocurre un día: feriado, fechas de UTP y entregas de unidades
function eventosDia(iso, niv) {
  const l = [];
  if (FERIADOS[iso]) l.push({ titulo: FERIADOS[iso], cls: "feriado", etiqueta: "Feriado", sin: true, desde: iso, hasta: iso, k: "f" + iso });
  (fechasCal || []).filter(e => e.desde <= iso && iso <= e.hasta && paraNivel(e, niv))
    .forEach(e => l.push({ titulo: e.titulo, cls: e.tipo, etiqueta: CAL_TIPOS[e.tipo] || "", sin: e.sin_clases, desde: e.desde, hasta: e.hasta, nota: e.nota, nivel: e.nivel_slug, id: e.id, k: "u" + e.id }));
  Object.entries(plazos || {}).filter(([, f]) => f === iso).forEach(([n]) => l.push({ titulo: `Entrega Unidad ${n} a UTP`, cls: "entrega", etiqueta: "Entrega a UTP", desde: iso, hasta: iso, k: "p" + n }));
  return l;
}
// motivo por el que un día de lunes a viernes no tiene clases para ese nivel ("" si hay clases)
function sinClases(iso, niv) {
  const uno = (tipo, f) => { const l = (fechasCal || []).filter(e => e.tipo === tipo && (niv ? paraNivel(e, niv) : !e.nivel_slug)).map(e => e.desde).sort(); return f === "min" ? l[0] : l[l.length - 1]; };
  const ini = uno("inicio", "max"), fin = uno("termino", "min");
  if (ini && iso < ini) return "Antes del inicio de clases";
  if (fin && iso > fin) return "Terminaron las clases";
  return eventosDia(iso, niv).find(e => e.sin && (niv || !e.nivel))?.titulo || "";
}
const SEMANA = n => Array.from({ length: n }, (_, i) => i);
const diasDeSemana = lunes => SEMANA(5).map(i => masDias(lunes, i));

let calVista = "mes", calFecha = null;
// dibuja el calendario dentro de un contenedor (pestaña o ventana emergente). op: {nivel, editar(evento|null, fecha)}
function pintarCalendario(cont, op = {}) {
  if (!calFecha) { const h = hoyISO(); calFecha = h >= "2027-03-01" && h <= CAL_MAX ? h : "2027-03-01"; }
  const hoy = hoyISO(), mes = calFecha.slice(0, 7), primero = mes + "-01";
  const finMes = masDias(isoDe(new Date(+mes.slice(0, 4), +mes.slice(5, 7), 1, 12)), -1);
  const enMes = calVista === "mes", lun = lunesDe(calFecha);
  const a = enMes ? primero : lun, b = enMes ? finMes : masDias(lun, 6);
  const mover = n => { if (enMes) { const d = diaDe(primero); d.setMonth(d.getMonth() + n); calFecha = isoDe(d); } else calFecha = masDias(lun, 7 * n); pintarCalendario(cont, op); };
  const titulo = enMes ? fechaLarga(primero, { month: "long", year: "numeric" }) : "Semana del " + rangoCL(lun, masDias(lun, 4));
  const habiles = []; for (let d = a; d <= b; d = masDias(d, 1)) if (!finde(d)) habiles.push(d);
  const con = habiles.filter(d => !sinClases(d, op.nivel)).length;
  const chip = e => `<span class="ev ${esc(e.cls)}" title="${esc(e.titulo)}">${esc(e.titulo)}</span>`;
  const para = e => e.nivel ? ` · Solo ${esc(nivelNombre(e.nivel))}` : "";
  let cuerpo;
  if (enMes) {
    const ini = lunesDe(primero), n = Math.ceil((Math.round((diaDe(finMes) - diaDe(ini)) / 864e5) + 1) / 7) * 7;
    const eventos = new Map();
    for (let d = a; d <= b; d = masDias(d, 1)) eventosDia(d, op.nivel).forEach(e => eventos.set(e.k, e));
    cuerpo = `<div class="mes"><div class="dsem">${["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(x => `<span>${x}</span>`).join("")}</div>
      <div class="dias">${SEMANA(n).map(i => { const d = masDias(ini, i), fuera = d.slice(0, 7) !== mes;
        // los períodos largos con clases (como el DIA) se marcan solo al empezar y al terminar
        const ev = eventosDia(d, op.nivel).filter(e => e.sin || e.hasta <= masDias(e.desde, 13) || d === e.desde || d === e.hasta);
        if (fuera) return `<span class="dia fuera"><span class="num">${+d.slice(8)}</span></span>`;
        return `<button class="dia ${finde(d) ? "finde" : sinClases(d, op.nivel) ? "libre" : ""} ${d === hoy ? "hoy" : ""}" data-dia="${d}" aria-label="${esc(fechaLarga(d) + (ev.length ? ": " + ev.map(e => e.titulo).join(", ") : ""))}"><span class="num">${+d.slice(8)}</span>${ev.slice(0, 3).map(chip).join("")}${ev.length > 3 ? `<span class="mas">+${ev.length - 3} más</span>` : ""}</button>`; }).join("")}</div></div>
      <h3 class="calh">Este mes</h3>
      ${eventos.size ? `<ul class="agenda">${[...eventos.values()].sort((x, y) => x.desde.localeCompare(y.desde)).map(e => `<li><span class="ev ${esc(e.cls)}">${esc(e.etiqueta)}</span><div><b>${esc(e.titulo)}</b><div class="muted">${esc(rangoCL(e.desde, e.hasta))}${para(e)}${e.sin ? " · Sin clases" : ""}</div>${e.nota ? `<div class="muted">${esc(e.nota)}</div>` : ""}</div>${op.editar && e.id ? `<button class="mini" data-cedit="${esc(e.id)}">Editar</button>` : ""}</li>`).join("")}</ul>` : `<p class="muted">No hay feriados ni fechas especiales.</p>`}`;
  } else {
    cuerpo = `<ul class="sem">${SEMANA(7).map(i => masDias(lun, i)).filter(d => !finde(d) || eventosDia(d, op.nivel).length).map(d => { const ev = eventosDia(d, op.nivel), m = sinClases(d, op.nivel);
      return `<li class="${m || finde(d) ? "libre" : ""} ${d === hoy ? "hoy" : ""}"><div class="sd"><b>${esc(fechaLarga(d, { weekday: "long" }))}</b><span>${esc(fechaLarga(d, { day: "numeric", month: "short" }))}</span></div>
        <div class="se">${ev.map(e => `<div><span class="ev ${esc(e.cls)}">${esc(e.etiqueta)}</span> <b>${esc(e.titulo)}</b>${para(e)}${e.nota ? `<div class="muted">${esc(e.nota)}</div>` : ""}</div>`).join("")}
        <span class="muted">${finde(d) ? "Fin de semana" : m ? (ev.some(e => e.sin) ? "Sin clases" : esc(m)) : "Clases normales"}</span></div></li>`; }).join("")}</ul>`;
  }
  cont.innerHTML = `<div class="calbar"><div class="row"><button data-cmov="-1" aria-label="${enMes ? "Mes" : "Semana"} anterior">‹</button><h3 aria-live="polite">${esc(titulo)}</h3><button data-cmov="1" aria-label="${enMes ? "Mes" : "Semana"} siguiente">›</button></div>
      <div class="row">${hoy >= CAL_MIN && hoy <= CAL_MAX ? `<button data-choy>Hoy</button>` : ""}<div class="seg" role="group" aria-label="Vista"><button data-cvis="mes" aria-pressed="${enMes}">Mes</button><button data-cvis="semana" aria-pressed="${!enMes}">Semana</button></div>${op.editar ? `<button class="pri" data-cnueva>+ Agregar fecha</button>` : ""}</div></div>
    ${calFalla ? `<div class="aviso">No se pudieron cargar las fechas del liceo. Se muestran solo los feriados.</div>` : ""}
    <p class="caltot"><b>${con} ${con === 1 ? "día" : "días"} de clases</b> ${enMes ? "este mes" : "esta semana"}${op.nivel ? " en " + esc(nivelNombre(op.nivel)) : ""}</p>${cuerpo}`;
  const q = (s, f) => cont.querySelectorAll(s).forEach(f);
  q("[data-cmov]", x => { const n = +x.dataset.cmov, tope = n < 0 ? a <= CAL_MIN : b >= CAL_MAX; x.disabled = tope; x.onclick = () => { mover(n); cont.querySelector(`[data-cmov="${n}"]`)?.focus(); }; });
  q("[data-choy]", x => x.onclick = () => { calFecha = hoy; pintarCalendario(cont, op); });
  q("[data-cvis]", x => x.onclick = () => { calVista = x.dataset.cvis; pintarCalendario(cont, op); });
  q("[data-dia]", x => x.onclick = () => { calFecha = x.dataset.dia; calVista = "semana"; pintarCalendario(cont, op); });
  q("[data-cnueva]", x => x.onclick = () => op.editar(null, enMes ? "" : calFecha));
  q("[data-cedit]", x => x.onclick = () => op.editar(fechasCal.find(e => e.id === x.dataset.cedit)));
}

// botón flotante del editor: abre el calendario encima, sin redibujar la planificación ni tocar lo escrito
function botonCalendario(nivel, alCerrar) {
  return () => {
    const antes = document.activeElement;
    $modal.innerHTML = `<div class="card ficha" role="dialog" aria-modal="true" aria-label="Calendario"><div class="row" style="margin-bottom:8px"><h2 style="margin:0;flex:1">Calendario 2027</h2><button id="mNo">✕ Cerrar</button></div><div id="mCal"></div></div>`;
    $modal.classList.remove("hidden");
    const cerrar = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; $modal.onclick = null; document.removeEventListener("keydown", tecla); antes?.focus?.({ preventScroll: true }); alCerrar?.(); };
    const tecla = e => { if (e.key === "Escape") cerrar(); };
    document.addEventListener("keydown", tecla);
    $modal.onclick = e => { if (e.target === $modal) cerrar(); };
    document.getElementById("mNo").onclick = cerrar;
    pintarCalendario(document.getElementById("mCal"), { nivel: nivel() });
    document.getElementById("mNo").focus();
  };
}
const BTN_CAL = `<button class="flotante noprint" id="bCal"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Calendario</button>`;

// recorre las semanas de una unidad: cuenta solo las que tienen clases y anota las que quedan más cortas
function semanasUnidad(inicio, cuantas, niv) {
  const cortas = []; let hechas = 0, fin = "", lun = lunesDe(inicio), completa = true;
  for (let v = 0; hechas < cuantas; v++, lun = masDias(lun, 7)) {
    if (v > 60 || lun > CAL_MAX) { completa = false; break; }
    const dias = diasDeSemana(lun).filter(d => d >= inicio);
    const libres = dias.map(d => ({ d, m: sinClases(d, niv) })).filter(x => x.m), hay = dias.filter(d => !sinClases(d, niv));
    if (hay.length) { hechas++; fin = hay[hay.length - 1]; }
    if (libres.length && libres.some(x => x.m !== "Terminaron las clases" && x.m !== "Antes del inicio de clases")) cortas.push({ lun, libres, quedan: hay.length });
  }
  return { cortas, fin, completa };
}
function avisoSemanas(p) {
  const n = Math.floor(parseFloat(p.semanas));
  if (!p.inicio) return `<span class="muted">Si escribes la fecha de inicio, te avisamos qué semanas tienen menos clases por feriados o actividades.</span>`;
  if (!(n > 0)) return `<span class="muted">Escribe la duración en semanas para ver cuáles tienen menos clases.</span>`;
  const { cortas, fin, completa } = semanasUnidad(p.inicio, n, p.nivel_slug);
  const motivo = l => { const m = new Map(); l.forEach(x => m.set(x.m, [...(m.get(x.m) || []), x.d])); return [...m].map(([t, ds]) => `${t} (${rangoCL(ds[0], ds[ds.length - 1])})`).join(", "); };
  const hasta = !completa ? `<b>Ojo:</b> desde el ${esc(fechaLarga(p.inicio))} no alcanzan ${n} semanas antes de que terminen las clases.` : `Esta unidad terminaría cerca del <b>${esc(fechaLarga(fin))}</b>.`;
  return hasta + (cortas.length ? `<div style="margin-top:4px"><b>Semanas con menos clases:</b></div><ul>${cortas.map(c => `<li>Semana del ${esc(fechaLarga(c.lun, { day: "numeric", month: "long" }))}: ${esc(motivo(c.libres))}. <b>${c.quedan ? `Quedan ${c.quedan} ${c.quedan === 1 ? "día" : "días"} de clases.` : "No hay clases; esta semana no se cuenta."}</b></li>`).join("")}</ul>` : ` Todas sus semanas tienen clases completas.`);
}

async function vCalendario(v) {
  await Promise.all([cargarCalendario(true), cargarPlazos()]);
  v.innerHTML = `<div class="card"><h2>Calendario 2027</h2><p class="muted">${yo.rol === "utp" ? "Agrega aquí recesos, actividades y otras fechas del liceo. Todos los docentes las ven al instante." : "Feriados y fechas importantes del liceo. Presiona un día para ver su semana."}</p><div id="cal"></div></div>`;
  const cal = document.getElementById("cal"), op = yo.rol === "utp" ? { editar: (e, f) => fichaFecha(e, f, () => pintarCalendario(cal, op)) } : {};
  pintarCalendario(cal, op);
}
function fichaFecha(e, fecha, listo) {
  const x = e || { titulo: "", desde: fecha || "", hasta: "", tipo: "actividad", nivel_slug: "", sin_clases: false, nota: "" };
  $modal.innerHTML = `<div class="card" style="max-height:92vh;overflow:auto"><h2>${e ? "Editar fecha" : "Agregar fecha"}</h2>
    <label for="cT">Nombre</label><input id="cT" maxlength="80" value="${esc(x.titulo)}" placeholder="Por ejemplo: Receso de Fiestas Patrias">
    <div class="grid" style="grid-template-columns:1fr 1fr;margin-top:10px"><div><label for="cD">Desde</label><input type="date" id="cD" min="${CAL_MIN}" max="${CAL_MAX}" value="${esc(x.desde)}"></div>
    <div><label for="cH">Hasta</label><input type="date" id="cH" min="${CAL_MIN}" max="${CAL_MAX}" value="${esc(x.hasta === x.desde ? "" : x.hasta)}"></div></div>
    <p class="muted" style="margin:4px 0 10px">Si dura un solo día, deja «Hasta» en blanco.</p>
    <div class="grid" style="grid-template-columns:1fr 1fr"><div><label for="cK">Tipo</label><select id="cK">${Object.entries(CAL_TIPOS).map(([k, t]) => `<option value="${k}" ${x.tipo === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <div><label for="cN">Para quién</label><select id="cN"><option value="">Todo el liceo</option>${NIVELES.map(([k, t]) => `<option value="${k}" ${x.nivel_slug === k ? "selected" : ""}>Solo ${t}</option>`).join("")}</select></div></div>
    <label class="check" style="font-size:15px;margin:12px 0"><input type="checkbox" id="cS" ${x.sin_clases ? "checked" : ""}> Ese día no hay clases</label>
    <label for="cO">Nota (opcional)</label><input id="cO" maxlength="200" value="${esc(x.nota)}">
    <div class="row" style="margin-top:14px"><button class="pri" id="cG">Guardar</button><button id="cX">Cancelar</button><span style="flex:1"></span>${e ? `<button class="del" id="cB">Eliminar</button>` : ""}</div><p id="cM" class="error" role="alert"></p></div>`;
  $modal.classList.remove("hidden");
  const g = i => document.getElementById(i), cerrar = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; };
  if (!e) g("cT").focus();
  g("cK").onchange = () => { if (g("cK").value === "receso") g("cS").checked = true; if (["inicio", "termino"].includes(g("cK").value)) g("cS").checked = false; };
  g("cX").onclick = cerrar;
  const fin = async r => { if (r.error) { g("cM").textContent = "No se pudo guardar: " + r.error.message; return; } cerrar(); await cargarCalendario(true); listo(); };
  g("cG").onclick = async () => {
    const f = { titulo: g("cT").value.trim(), desde: g("cD").value, hasta: g("cH").value || g("cD").value, tipo: g("cK").value, nivel_slug: g("cN").value || null, sin_clases: g("cS").checked, nota: g("cO").value.trim() };
    if (!f.titulo) { g("cM").textContent = "Escribe el nombre."; return; }
    if (!f.desde) { g("cM").textContent = "Elige la fecha."; return; }
    if (f.hasta < f.desde) { g("cM").textContent = "«Hasta» no puede ser antes que «Desde»."; return; }
    if (f.desde < CAL_MIN || f.hasta > CAL_MAX) { g("cM").textContent = "La fecha debe ser del año 2027."; return; }
    calFecha = f.desde;
    await fin(e ? await sb.from("calendario").update(f).eq("id", e.id) : await sb.from("calendario").insert(f));
  };
  if (e) g("cB").onclick = async () => { cerrar(); if (await confirmar(`¿Eliminar «${e.titulo}» del calendario?`)) { const r = await sb.from("calendario").delete().eq("id", e.id); if (r.error) { alertaVista(document.getElementById("vista"), r.error.message); return; } await cargarCalendario(true); listo(); } };
}

// ---------- PACI: planificación individual por estudiante ----------
const esDif = () => yo?.rol === "diferencial";
const ROLES = { docente: "Docente", diferencial: "Educador/a diferencial", utp: "UTP" };
const ADECUACIONES = {
  mantener: ["Mantener", "El mismo objetivo del curso, con apoyos de acceso"],
  graduar: ["Graduar complejidad", "El mismo aprendizaje con menor o mayor complejidad"],
  priorizar: ["Priorizar", "Se trabajan primero los aprendizajes más importantes"],
  temporalizar: ["Temporalizar", "Más tiempo, o el objetivo dividido en etapas"],
  enriquecer: ["Enriquecer", "Se agregan aprendizajes que el curso no tiene"],
  eliminar: ["Eliminar", "Último recurso, con justificación obligatoria"]
};
const APOYOS = {
  "Presentación de la información": ["Apoyo visual o pictogramas", "Instrucciones breves y paso a paso", "Texto ampliado o adaptado", "Lectura en voz alta o audio", "Material concreto"],
  "Formas de respuesta": ["Respuesta oral", "Respuesta con dibujos o esquemas", "Uso de computador o tableta", "Selección de alternativas en vez de desarrollo", "Apoyo de un adulto para escribir"],
  "Entorno": ["Ubicación cerca del docente", "Espacio con menos ruido o distractores", "Trabajo con tutor o compañero de apoyo", "Trabajo en grupo pequeño"],
  "Tiempo y horario": ["Tiempo adicional", "Evaluación en varias sesiones", "Pausas durante la actividad", "Cambio de horario de la evaluación"]
};
const LOGROS = { "": "Sin registrar", logrado: "Logrado", proceso: "En proceso", porlograr: "Por lograr" };

async function estudiantesPaci(cursoId) {
  let q = sb.from("estudiantes_paci").select("*");
  if (cursoId) q = q.eq("curso_id", cursoId).eq("activo", true);
  const { data, error } = await q.order("nombre");
  if (error) throw error;
  return data;
}
async function planesPaci(filtro) {
  let q = sb.from("planificaciones_paci").select("*,estudiantes_paci(nombre,curso_id,apoyos,apoyos_nota,vigencia,activo),perfiles!planificaciones_paci_docente_id_fkey(nombre)");
  Object.entries(filtro || {}).forEach(([k, val]) => { q = q.eq(k, val); });
  const { data, error } = await q.order("curso").order("asignatura").order("unidad_n");
  if (error) throw error;
  await ponerNombres(data);
  return data;
}
// el educador diferencial no puede leer los perfiles (correos): recibe solo los nombres
let nombresCache = null;
async function ponerNombres(lista) {
  if (!esDif()) return;
  if (!nombresCache) { const { data } = await sb.rpc("nombres_docentes"); nombresCache = Object.fromEntries((data || []).map(d => [d.id, d.nombre])); }
  lista.forEach(p => { p.perfiles = { nombre: nombresCache[p.docente_id] || "" }; });
}
function estadoPaci(p) {
  if (!p.entregado_en) return { txt: "Borrador", cls: "" };
  const vale = f => f && new Date(f) >= new Date(p.entregado_en);
  if (vale(p.retro_en) && p.retro_estado === "aprobada") return { txt: "Aprobada por UTP", cls: "ok" };
  if (vale(p.retro_en) && p.retro_estado === "observada") return { txt: "Con observaciones de UTP", cls: "warn" };
  if (vale(p.pie_en) && p.pie_estado === "revisada") return { txt: "Revisada por PIE", cls: "info" };
  if (vale(p.pie_en) && p.pie_estado === "observada") return { txt: "Con observaciones de PIE", cls: "warn" };
  return { txt: "En revisión PIE", cls: "info" };
}
const filaPaci = (f, oa, nivel, asig) => ({ oa: f.oa || "", propio: !!f.propio, cod: f.propio ? "Objetivo propio" : corto(f.oa) + (nivel ? " · " + nivel : ""), base: oa ? oa.texto : f.texto || "",
  tipo: "", motivo: "", texto: oa ? oa.texto : f.texto || "", ind: [...(f.ind ?? oa?.indicadores ?? [])].filter(x => x && x.trim()), foco: f.foco || "", logro: "" });
// convierte las filas de la planificación del curso en filas para adaptar
async function filasDesdeCurso(plan) {
  const sal = [];
  for (const f of plan.filas || []) {
    if (f.propio) { if (f.texto?.trim()) sal.push(filaPaci(f)); continue; }
    if (!f.oa) continue;
    const { data } = await sb.from("curriculo_oa").select("codigo,texto,indicadores,nivel_slug").eq("codigo", f.oa).limit(1);
    const oa = data?.[0];
    sal.push(filaPaci(f, oa || { texto: "", indicadores: [] }, oa && oa.nivel_slug !== plan.nivel_slug ? nivelNombre(oa.nivel_slug) : ""));
  }
  return sal;
}

// recuadro que aparece en la planificación del curso
async function cajaPaci(p, guardarCurso, vigente, cache) {
  const caja = document.getElementById("paciBox");
  if (!caja || !p.curso_id) return;
  let ests, planes;
  try {
    const k = [p.curso_id, p.asignatura_slug, p.unidad_n, p.docente_id].join("|");
    ests = cache[k]?.ests || await estudiantesPaci(p.curso_id);
    planes = cache[k]?.planes || ests.length && p.asignatura_slug ? await planesPaci({ docente_id: p.docente_id, asignatura_slug: p.asignatura_slug, unidad_n: String(p.unidad_n) }) : [];
    cache[k] = { ests, planes };
  } catch (e) { if (caja.isConnected) caja.innerHTML = `<div class="card noprint"><p class="error">No se pudieron cargar los estudiantes con PACI: ${esc(e.message)}</p></div>`; return; }
  if (!caja.isConnected || !vigente() || !ests.length) return;
  const crea = p.docente_id === yo.id && !esDif();
  caja.innerHTML = `<div class="card noprint paci"><h2>${ests.length === 1 ? "1 estudiante con PACI" : ests.length + " estudiantes con PACI"} en ${esc(p.curso)}</h2>
    <p class="muted">Cada estudiante tiene su propia planificación para esta asignatura y unidad. Estos nombres no salen en la hoja impresa del curso.</p>
    <div class="unis">${ests.map(e => { const pl = planes.find(x => x.estudiante_id === e.id), s = pl && estadoPaci(pl);
      return `<div class="uni ${pl ? "" : "vacia"}"><div class="un">${esc(e.nombre)}</div>
        ${s ? `<div><span class="pill ${s.cls}">${s.txt}</span></div><button class="mini pri" data-pabrir="${esc(pl.id)}">Abrir planificación PACI</button>`
            : crea ? `<button class="mini" data-pcrear="${esc(e.id)}" ${p.asignatura_slug ? "" : "disabled"}>+ Adaptar esta unidad</button>` : `<span class="muted">Sin planificación PACI</span>`}</div>`; }).join("")}</div>
    <p id="paciMsg" class="muted" style="margin-bottom:0"></p></div>`;
  const avisar = t => { const m = document.getElementById("paciMsg") || document.getElementById("msg"); if (m) m.textContent = t; };
  const antes = async () => { const r = await guardarCurso(); if (!r) avisar( "Primero hay que guardar la planificación del curso: " + document.getElementById("msg").textContent); return r; };
  caja.querySelectorAll("[data-pabrir]").forEach(b => b.onclick = async () => { if (await antes()) render("paci", b.dataset.pabrir); });
  caja.querySelectorAll("[data-pcrear]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    if (!(await antes())) { b.disabled = false; return; }
    const { data, error } = await sb.from("planificaciones_paci").insert({ estudiante_id: b.dataset.pcrear, docente_id: yo.id, asignatura_slug: p.asignatura_slug, asignatura: p.asignatura, nivel_slug: p.nivel_slug,
      curso: p.curso, semestre: p.semestre, unidad_n: String(p.unidad_n), unidad_titulo: p.unidad_titulo || "", filas: await filasDesdeCurso(p) }).select("id").single();
    if (error) { b.disabled = false; avisar("No se pudo crear: " + error.message); return; }
    render("paci", data.id);
  });
}

function tablaPaci(lista, conDocente) {
  if (!lista.length) return `<p class="muted">Aún no hay planificaciones PACI.</p>`;
  return `<div class="scroll"><table class="list"><tr><th>Estudiante</th><th>Curso</th>${conDocente ? "<th>Docente</th>" : ""}<th>Asignatura</th><th>Unidad</th><th>Estado</th><th></th></tr>
    ${lista.map(p => { const s = estadoPaci(p); return `<tr><td>${esc(p.estudiantes_paci?.nombre)}</td><td>${esc(p.curso)}</td>${conDocente ? `<td>${esc(p.perfiles?.nombre)}</td>` : ""}<td>${esc(p.asignatura)}</td>
      <td>U${esc(p.unidad_n)}${p.unidad_titulo ? ": " + esc(p.unidad_titulo) : ""}</td><td><span class="pill ${s.cls}">${s.txt}</span></td><td><button class="mini" data-pabrir="${esc(p.id)}">Abrir</button></td></tr>`; }).join("")}</table></div>`;
}
const enlazarPaci = () => document.querySelectorAll("[data-pabrir]").forEach(b => b.onclick = () => render("paci", b.dataset.pabrir));

// pestaña de UTP (administra la nómina) y de educación diferencial (solo ve)
async function vPaciLista(v) {
  await cargarCursos();
  const [ests, planes] = await Promise.all([estudiantesPaci(), planesPaci()]);
  const utp = yo.rol === "utp", conEst = new Set(ests.map(e => e.curso_id));
  const cursos = cursosCache.filter(c => utp || conEst.has(c.id)).sort((a, b) => ORDEN.indexOf(a.nivel_slug) - ORDEN.indexOf(b.nivel_slug) || a.orden - b.orden);
  v.innerHTML = `<div class="card"><h2>Estudiantes con PACI por curso</h2>
    <p class="muted">${utp ? "Agrega aquí a los estudiantes de cada curso. Aparecen automáticamente a los docentes cuando eligen ese curso. Escribe solo nombre y primer apellido: no anotes RUT ni diagnósticos." : "La Unidad Técnico-Pedagógica mantiene esta nómina."}</p>
    <div class="grid g2">${cursos.map(c => `<div class="card" style="margin:0"><h3 style="margin-top:0">${esc(nombreCurso(c))}</h3>
      ${ests.filter(e => e.curso_id === c.id).map(e => `<div class="row" style="margin-bottom:6px"><span style="flex:1">${esc(e.nombre)}${e.activo ? "" : ` <span class="pill">Archivado</span>`}<br><span class="muted">${e.apoyos.length ? e.apoyos.length + " apoyo(s) de acceso" : "Sin apoyos de acceso registrados"}</span></span>
        <button class="mini" data-ficha="${esc(e.id)}">${utp ? "Editar ficha" : "Ver ficha"}</button></div>`).join("") || `<p class="muted">Sin estudiantes.</p>`}
      ${utp ? `<form class="row" data-nest="${esc(c.id)}"><input placeholder="Nombre y primer apellido" maxlength="80" minlength="2" required aria-label="Nuevo estudiante de ${esc(nombreCurso(c))}" style="flex:1"><button class="mini pri">Agregar</button></form>` : ""}</div>`).join("") || `<p class="muted">Aún no hay estudiantes en la nómina.</p>`}</div>
    <p id="peMsg" class="error"></p></div>
    <div class="card"><h2>Planificaciones PACI</h2>${tablaPaci(planes, true)}</div>`;
  enlazarPaci();
  document.querySelectorAll("[data-nest]").forEach(f => f.onsubmit = async e => {
    e.preventDefault(); const nombre = f.querySelector("input").value.trim(); if (nombre.length < 2) return;
    const { error } = await sb.from("estudiantes_paci").insert({ curso_id: f.dataset.nest, nombre });
    if (error) { peMsg.textContent = error.message; return; }
    render();
  });
  document.querySelectorAll("[data-ficha]").forEach(b => b.onclick = () => fichaPaci(ests.find(e => e.id === b.dataset.ficha), planes.filter(p => p.estudiante_id === b.dataset.ficha).length));
}
function fichaPaci(e, nPlanes) {
  const utp = yo.rol === "utp", ro = utp ? "" : "disabled";
  $modal.innerHTML = `<div class="card ficha"><h2>Ficha PACI</h2>
    <div class="grid g4"><div style="grid-column:span 2"><label for="fNom">Nombre y primer apellido</label><input id="fNom" maxlength="80" value="${esc(e.nombre)}" ${ro}></div>
    <div><label for="fCur">Curso</label><select id="fCur" ${ro}>${cursosCache.map(c => `<option value="${esc(c.id)}" ${c.id === e.curso_id ? "selected" : ""}>${esc(nombreCurso(c))}</option>`).join("")}</select></div>
    <div><label for="fVig">Tiempo de aplicación</label><select id="fVig" ${ro}>${["Anual", "Primer Semestre", "Segundo Semestre"].map(x => `<option ${x === e.vigencia ? "selected" : ""}>${x}</option>`).join("")}</select></div></div>
    <h3>Apoyos de acceso</h3><p class="muted">Se muestran en todas las asignaturas del estudiante.</p>
    <div class="grid g2">${Object.entries(APOYOS).map(([t, l]) => `<fieldset><legend>${esc(t)}</legend>${l.map(x => `<label class="check"><input type="checkbox" data-ap value="${esc(x)}" ${e.apoyos.includes(x) ? "checked" : ""} ${ro}> ${esc(x)}</label>`).join("")}</fieldset>`).join("")}</div>
    <p><label for="fNota">Otros apoyos</label><textarea id="fNota" class="crece" style="--l:4" ${ro} placeholder="Describe el apoyo, no el diagnóstico">${esc(e.apoyos_nota)}</textarea></p>
    <div class="row">${utp ? `<button class="pri" id="fGu">Guardar</button>` : ""}<button id="fCe">Cerrar</button><span style="flex:1"></span>${utp ? `<button id="fAr">${e.activo ? "Archivar" : "Reactivar"}</button><button class="del" id="fEl">Eliminar</button>` : ""}</div>
    <p id="fMsg" class="error"></p></div>`;
  $modal.classList.remove("hidden");
  crecerTodas($modal);
  const cerrar = () => { $modal.classList.add("hidden"); $modal.innerHTML = ""; };
  document.getElementById("fCe").onclick = cerrar;
  if (!utp) return;
  const aplicar = async cambios => { const { error } = await sb.from("estudiantes_paci").update(cambios).eq("id", e.id); if (error) { document.getElementById("fMsg").textContent = error.message; return; } cerrar(); render(); };
  document.getElementById("fGu").onclick = () => aplicar({ nombre: fNom.value.trim(), curso_id: fCur.value, vigencia: fVig.value, apoyos: [...$modal.querySelectorAll("[data-ap]:checked")].map(i => i.value), apoyos_nota: fNota.value.trim() });
  document.getElementById("fAr").onclick = () => aplicar({ activo: !e.activo });
  document.getElementById("fEl").onclick = async () => {
    if (!(await confirmar(`¿Eliminar a ${e.nombre}${nPlanes ? ` y sus ${nPlanes} planificación(es) PACI` : ""}? No se puede deshacer. Si solo quieres ocultarlo, usa «Archivar».`))) return;
    const { error } = await sb.from("estudiantes_paci").delete().eq("id", e.id);
    if (error) alertaVista(document.getElementById("vista"), error.message); else render();
  };
}

// elegir un OA de cualquier nivel (también anteriores) para agregarlo a la planificación PACI
async function elegirOA(p, usados) {
  const idx = await cargarIndice();
  const asigs = [...new Map(idx.map(i => [i.asignatura_slug, i.asignatura])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const nivelesDe = a => idx.filter(i => i.asignatura_slug === a && i.total).map(i => i.nivel_slug).sort((x, y) => ORDEN.indexOf(x) - ORDEN.indexOf(y));
  let a = asigs.some(x => x[0] === p.asignatura_slug) ? p.asignatura_slug : asigs[0][0], n = nivelesDe(a).includes(p.nivel_slug) ? p.nivel_slug : nivelesDe(a).at(-1);
  return new Promise(res => {
    const fin = x => { $modal.classList.add("hidden"); $modal.innerHTML = ""; res(x); };
    const pintar = async () => {
      const oas = await curriculo(a, n);
      $modal.innerHTML = `<div class="card ficha"><h2>Agregar un OA</h2><p class="muted">Puedes elegir objetivos de este nivel o de niveles anteriores.</p>
        <div class="grid g2"><div><label for="oA">Asignatura</label><select id="oA">${asigs.map(([k, t]) => `<option value="${esc(k)}" ${k === a ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
        <div><label for="oN">Nivel</label><select id="oN">${nivelesDe(a).map(k => `<option value="${esc(k)}" ${k === n ? "selected" : ""}>${esc(nivelNombre(k))}</option>`).join("")}</select></div></div>
        <div class="oalista">${oas.map((o, i) => `<button data-o="${i}" ${usados.has(o.codigo) ? "disabled" : ""}><b>${esc(corto(o.codigo))}</b> ${esc(o.texto.slice(0, 220))}${o.texto.length > 220 ? "…" : ""}</button>`).join("")}</div>
        <button id="oX">Cancelar</button></div>`;
      $modal.classList.remove("hidden");
      oA.onchange = () => { a = oA.value; n = nivelesDe(a).includes(n) ? n : nivelesDe(a).at(-1); pintar(); };
      oN.onchange = () => { n = oN.value; pintar(); };
      oX.onclick = () => fin(null);
      $modal.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { const o = oas[+b.dataset.o]; fin(filaPaci({ oa: o.codigo }, o, n !== p.nivel_slug || a !== p.asignatura_slug ? (a !== p.asignatura_slug ? asigs.find(x => x[0] === a)[1] + " " : "") + nivelNombre(n) : "")); });
    };
    pintar();
  });
}

// casillas PACI (clase crece): parten con --l líneas y crecen con el texto, sin barra interna
function crecer(t) {
  if (!t.offsetWidth) return;   // oculta, por ejemplo al imprimir
  const y = window.scrollY;
  t.style.height = "auto";
  t.style.height = t.scrollHeight + t.offsetHeight - t.clientHeight + "px";
  if (window.scrollY !== y) window.scrollTo(0, y);
}
const crecerTodas = raiz => raiz.querySelectorAll("textarea.crece").forEach(crecer);
document.addEventListener("input", e => { if (e.target.matches?.("textarea.crece")) crecer(e.target); });
window.addEventListener("resize", () => crecerTodas(document));

async function vPaci(id) {
  $app.innerHTML = `<p class="muted">Cargando planificación PACI…</p>`;
  const p = (await planesPaci({ id }))[0];
  if (!p) throw new Error("Esta planificación PACI no existe o no tienes acceso.");
  await Promise.all([cargarCalendario(), cargarPlazos()]);
  const est = p.estudiantes_paci, edita = !esDif() && (yo.rol === "utp" || p.docente_id === yo.id), ro = edita ? "" : "disabled";
  // OA que el curso agregó después de crear esta planificación: se avisa, nunca se sobrescribe lo adaptado
  let nuevas = [], cursoPlan = null;
  {
    const { data } = await sb.from("planificaciones").select("id,nivel_slug,filas").eq("docente_id", p.docente_id).eq("asignatura_slug", p.asignatura_slug).eq("curso_id", est.curso_id).eq("unidad_n", p.unidad_n).limit(1);
    cursoPlan = data?.[0];
    const tengo = new Set(p.filas.map(f => f.oa).filter(Boolean));
    if (edita) nuevas = (cursoPlan?.filas || []).filter(f => f.oa && !tengo.has(f.oa));
  }
  let sucio = false;
  const apoyos = [...est.apoyos, ...(est.apoyos_nota ? [est.apoyos_nota] : [])];
  const area = (k, i, val, ph, lineas) => edita ? `<textarea class="crece screen-only" data-pf="${k}:${i}" placeholder="${esc(ph)}" style="--l:${lineas}">${esc(val)}</textarea><div class="foco-print print-only">${esc(val)}</div>` : `<div class="foco-print">${esc(val)}</div>`;
  const campo = (k, ph) => edita ? `<textarea class="crece screen-only" data-pc="${k}" placeholder="${esc(ph)}" style="--l:4">${esc(p[k])}</textarea><span class="print-only foco-print">${esc(p[k])}</span>` : `<span class="foco-print">${esc(p[k])}</span>`;
  const mensaje = t => { const m = document.getElementById("msg"); if (m) m.textContent = t; };

  function filaHtml(f, i) {
    return `<tr><td><div class="oa-cod">${esc(f.cod)}</div><div class="oa-txt">${esc(f.base)}</div>
        ${edita ? `<div class="editbar"><button class="mini" data-pup="${i}" aria-label="Subir">↑</button><button class="mini" data-pdn="${i}" aria-label="Bajar">↓</button><button class="mini del" data-prm="${i}">Quitar</button></div>` : ""}</td>
      <td>${edita ? `<select class="oaselect screen-only" data-ptipo="${i}" aria-label="Tipo de adecuación"><option value="">Elige la adecuación…</option>${Object.entries(ADECUACIONES).map(([k, [t]]) => `<option value="${k}" ${f.tipo === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}
        <div class="oa-cod ${edita ? "print-only" : ""}">${esc(ADECUACIONES[f.tipo]?.[0] || "Sin definir")}</div>
        ${f.tipo ? `<p class="muted noprint" style="margin:4px 0">${esc(ADECUACIONES[f.tipo][1])}.</p>` : ""}
        ${f.tipo === "eliminar" ? `<p class="aviso noprint">El Decreto 83 pide evitar la eliminación de aprendizajes básicos imprescindibles, como la lectoescritura y las operaciones matemáticas.</p>` : ""}
        ${f.tipo && f.tipo !== "mantener" ? area("motivo", i, f.motivo, "Motivo de la adecuación", 6) : ""}</td>
      ${f.tipo === "eliminar" ? `<td colspan="3" class="muted">Este objetivo no se trabaja con el estudiante en esta unidad.</td>` : `
      <td>${area("texto", i, f.texto, "Objetivo adaptado al estudiante", 6)}
        <div class="indic"><b>Indicadores</b>${edita ? `<textarea class="crece screen-only" data-pind="${i}" placeholder="Un indicador por línea" style="--l:5" aria-label="Indicadores, uno por línea">${esc(f.ind.join("\n"))}</textarea>` : ""}
        <ul class="ind ${edita ? "print-only" : ""}">${f.ind.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div></td>
      <td>${area("foco", i, f.foco, "Actividades, y cómo se evaluará al estudiante", 12)}</td>
      <td>${edita ? `<select class="oaselect screen-only" data-plogro="${i}" aria-label="Logro">${Object.entries(LOGROS).map(([k, t]) => `<option value="${k}" ${f.logro === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}<span class="${edita ? "print-only" : ""}">${f.logro ? LOGROS[f.logro] : ""}</span></td>`}</tr>`;
  }
  function revision(quien, estado, obs, fecha, opciones, puede, pre) {
    const vig = fecha && p.entregado_en && new Date(fecha) >= new Date(p.entregado_en);
    return `<div><h3 style="margin-top:0">${quien}</h3>${puede && p.entregado_en ? `<label for="${pre}E">Estado</label><select id="${pre}E">${Object.entries(opciones).map(([k, t]) => `<option value="${k}" ${estado === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      <label for="${pre}O" style="margin-top:8px">Observaciones para el docente</label><textarea id="${pre}O" class="crece" style="--l:4">${esc(obs)}</textarea><p><button class="pri" id="${pre}G">Guardar</button> <span class="error" id="${pre}M"></span></p>`
      : estado ? `<p><span class="pill ${estado === "observada" ? "warn" : "ok"}">${opciones[estado]}</span> <span class="muted">${new Date(fecha).toLocaleDateString("es-CL")}${vig ? "" : " (versión anterior)"}</span></p><div class="foco-print">${esc(obs)}</div>`
      : `<p class="muted">${p.entregado_en ? "Pendiente." : "El docente aún no la envía a revisión."}</p>`}</div>`;
  }
  function dibujar() {
    const s = estadoPaci(p), y = window.scrollY, x = document.querySelector(".scroll")?.scrollLeft || 0;
    $app.innerHTML = `<div class="card noprint"><div class="row"><button id="pVol">← Volver</button>${cursoPlan ? `<button id="pCur">Ver planificación del curso</button>` : ""}<span style="flex:1"></span><span class="pill ${s.cls}">${s.txt}</span>
      ${edita ? `<button class="pri" id="pGua">Guardar</button>` : ""}${edita && p.docente_id === yo.id ? `<button class="pri" id="pEnv">${p.entregado_en ? "Reenviar a revisión" : "Enviar a revisión"}</button>` : ""}
      <button id="pImp">Imprimir (horizontal)</button>${edita ? `<button class="del" id="pBor">Eliminar</button>` : ""}<span id="msg" class="muted"></span></div>
      ${edita ? "" : `<p class="muted">Vista de solo lectura: esta planificación es de ${esc(p.perfiles?.nombre)}.</p>`}</div>
    ${nuevas.length ? `<div class="aviso noprint">La planificación del curso tiene ${nuevas.length} OA que no están aquí. <button class="mini" id="pNue">Agregarlos para adaptar</button></div>` : ""}
    <div class="card noprint"><h2>Revisión</h2><div class="grid g2">
      ${revision("Educación diferencial (PIE)", p.pie_estado, p.pie_obs, p.pie_en, { revisada: "Revisada", observada: "Con observaciones" }, esDif(), "rp")}
      ${revision("Unidad Técnico-Pedagógica", p.retro_estado, p.retro, p.retro_en, { aprobada: "Aprobada", observada: "Con observaciones" }, yo.rol === "utp", "ru")}</div></div>
    <div class="card hoja-wrap"><div class="hoja">
      <div class="enc0"><img src="logo.png" alt=""><div><div class="titulo">PLAN DE ADECUACIONES CURRICULARES INDIVIDUALIZADO (PACI) 2027</div><div class="sub">LICEO POLIVALENTE NAHUELBUTA DE CONTULMO | UNIDAD TÉCNICO-PEDAGÓGICA</div></div><img src="logo.png" alt="" style="visibility:hidden"></div>
      <table class="enc"><tr><td><b>ESTUDIANTE:</b> ${esc(est.nombre)}</td><td><b>CURSO:</b> ${esc(p.curso)}</td><td><b>ASIGNATURA:</b> ${esc(p.asignatura)}</td><td><b>DOCENTE:</b> ${esc(p.perfiles?.nombre)}</td></tr>
        <tr><td colspan="2"><b>UNIDAD N.° / TÍTULO:</b> ${esc(p.unidad_n)}${p.unidad_titulo ? ": " + esc(p.unidad_titulo) : ""}</td><td><b>PERÍODO:</b> ${esc(p.semestre)}</td><td><b>TIEMPO DE APLICACIÓN:</b> ${esc(est.vigencia)}</td></tr>
        <tr><td colspan="4"><b>APOYOS DE ACCESO:</b> ${apoyos.length ? esc(apoyos.join(" · ")) : `<span class="muted">Sin apoyos registrados en la ficha.</span>`}</td></tr>
        <tr><td colspan="4"><b>ESTRATEGIAS Y RECURSOS EN ESTA ASIGNATURA:</b> ${campo("estrategias", "Estrategias metodológicas, materiales y personas que apoyan")}</td></tr></table>
      <div class="scroll"><table class="plan paci" style="margin-top:6px"><colgroup><col style="width:20%"><col style="width:17%"><col style="width:29%"><col style="width:24%"><col style="width:10%"></colgroup>
        <thead><tr><th>OBJETIVO DE REFERENCIA</th><th>ADECUACIÓN<small>(Tipo y motivo)</small></th><th>OBJETIVO E INDICADORES ADAPTADOS</th><th>ACTIVIDADES Y EVALUACIÓN</th><th>LOGRO</th></tr></thead>
        <tbody>${p.filas.map(filaHtml).join("")}
        ${edita ? `<tr class="noprint"><td colspan="5"><button id="pOA">+ Agregar OA (también de niveles anteriores)</button> <button id="pPro">+ Objetivo propio</button></td></tr>` : ""}
        <tr class="dua"><td colspan="5"><b>Resultados y ajustes al cerrar la unidad:</b> ${campo("cierre", "Qué logró, qué se ajusta para la próxima unidad")}</td></tr></tbody></table></div>
    </div></div>${BTN_CAL}`;
    crecerTodas($app);
    document.querySelector(".scroll").scrollLeft = x; window.scrollTo(0, y);
    enlazar();
    document.getElementById("bCal").onclick = botonCalendario(() => p.nivel_slug);
  }
  async function guardar() {
    mensaje("Guardando…");
    p.filas.forEach(f => { f.ind = f.ind.map(x => x.trim()).filter(Boolean); });
    const { error } = await sb.from("planificaciones_paci").update({ filas: p.filas, estrategias: p.estrategias, cierre: p.cierre }).eq("id", p.id);
    if (error) { mensaje("Error al guardar: " + error.message); return false; }
    sucio = false; mensaje("Guardado ✓ " + new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })); return true;
  }
  function enlazar() {
    const g = i => document.getElementById(i), todos = (s, fn) => document.querySelectorAll(s).forEach(fn);
    const marcar = () => { sucio = true; mensaje("Cambios sin guardar"); }, cambio = () => { sucio = true; dibujar(); mensaje("Cambios sin guardar"); };
    const salir = async (...a) => { if (sucio && !(await confirmar("Hay cambios sin guardar. ¿Salir de todos modos?"))) return; sucio = false; render(...a); };
    g("pVol").onclick = () => salir();
    if (g("pCur")) g("pCur").onclick = () => salir("editar", cursoPlan.id);
    g("pImp").onclick = () => { const s = sucio; dibujar(); if (s) mensaje("Cambios sin guardar"); setTimeout(() => window.print(), 80); };
    if (g("rpG")) g("rpG").onclick = async () => { const { data, error } = await sb.rpc("revisar_paci", { plan: p.id, estado: g("rpE").value, obs: g("rpO").value });
      if (error) { g("rpM").textContent = error.message; return; } Object.assign(p, { pie_estado: g("rpE").value, pie_obs: g("rpO").value, pie_en: data }); dibujar(); mensaje("Revisión guardada ✓"); };
    if (g("ruG")) g("ruG").onclick = async () => {
      if (sucio && !(await guardar())) return;
      const c = { retro_estado: g("ruE").value, retro: g("ruO").value, retro_en: new Date().toISOString(), retro_por: yo.id };
      const { data, error } = await sb.from("planificaciones_paci").update(c).eq("id", p.id).select("retro_en").single();
      if (error) { g("ruM").textContent = error.message; return; } Object.assign(p, c, data); dibujar(); mensaje("Retroalimentación guardada ✓"); };
    if (!edita) return;
    g("pGua").onclick = guardar;
    if (g("pEnv")) g("pEnv").onclick = async () => {
      const falta = !p.filas.length ? "Agrega al menos un objetivo." : p.filas.some(f => !f.tipo) ? "Elige la adecuación de cada objetivo." : p.filas.some(f => f.tipo !== "mantener" && !f.motivo.trim()) ? "Escribe el motivo de cada adecuación." : p.filas.some(f => f.tipo !== "eliminar" && !f.texto.trim()) ? "Hay un objetivo adaptado sin texto." : "";
      if (falta) { mensaje(falta); return; }
      if (!(await guardar())) return;
      const { data, error } = await sb.from("planificaciones_paci").update({ entregado_en: new Date().toISOString() }).eq("id", p.id).select("entregado_en").single();   // la hora la pone la base de datos
      if (error) { mensaje("Error al enviar: " + error.message); return; }
      p.entregado_en = data.entregado_en; dibujar(); mensaje("Enviada a revisión ✓");
    };
    g("pBor").onclick = async () => { if (!(await confirmar("¿Eliminar esta planificación PACI? No se puede deshacer."))) return; const { error } = await sb.from("planificaciones_paci").delete().eq("id", p.id); if (error) { mensaje(error.message); return; } sucio = false; render(); };
    if (g("pNue")) g("pNue").onclick = async () => { p.filas.push(...await filasDesdeCurso({ nivel_slug: cursoPlan.nivel_slug, filas: nuevas })); nuevas = []; cambio(); };
    g("pOA").onclick = async () => { const f = await elegirOA(p, new Set(p.filas.map(x => x.oa).filter(Boolean))); if (f) { p.filas.push(f); cambio(); } };
    g("pPro").onclick = () => { p.filas.push(filaPaci({ propio: true })); cambio(); };
    todos("[data-pf]", t => t.oninput = () => { const [k, i] = t.dataset.pf.split(":"); p.filas[+i][k] = t.value; marcar(); });
    todos("[data-pc]", t => t.oninput = () => { p[t.dataset.pc] = t.value; marcar(); });
    todos("[data-pind]", t => t.oninput = () => { p.filas[+t.dataset.pind].ind = t.value.split("\n"); marcar(); });
    todos("[data-ptipo]", t => t.onchange = () => { p.filas[+t.dataset.ptipo].tipo = t.value; cambio(); });
    todos("[data-plogro]", t => t.onchange = () => { p.filas[+t.dataset.plogro].logro = t.value; marcar(); });
    todos("[data-prm]", b => b.onclick = async () => { if (!(await confirmar("¿Quitar este objetivo de la planificación PACI?"))) return; p.filas.splice(+b.dataset.prm, 1); cambio(); });
    const mover = (i, d) => { const j = i + d; if (j < 0 || j >= p.filas.length) return; [p.filas[i], p.filas[j]] = [p.filas[j], p.filas[i]]; cambio(); };
    todos("[data-pup]", b => b.onclick = () => mover(+b.dataset.pup, -1));
    todos("[data-pdn]", b => b.onclick = () => mover(+b.dataset.pdn, 1));
  }
  window.onbeforeunload = () => sucio ? true : undefined;
  dibujar();
}

// ---------- inicio ----------
sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") vNuevaClave(); });
(async () => {
  await cargarPerfil();
  if (location.hash.includes("type=recovery")) return;
  render();
})();
}
