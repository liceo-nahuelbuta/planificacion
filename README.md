# Planificación por Unidades 2027 · Liceo Polivalente Nahuelbuta de Contulmo

Plataforma web para que cada docente planifique sus unidades 2027 (OA, indicadores de evaluación,
foco de trabajo y horas pedagógicas) y para que la Unidad Técnico-Pedagógica haga seguimiento y
analice la cobertura curricular.

- Sitio estático (HTML + JS) publicado con GitHub Pages.
- Datos y cuentas en Supabase (Postgres con políticas RLS). La clave incluida en `app.js` es la clave
  publicable de Supabase: es pública por diseño y los datos quedan protegidos por las políticas RLS.
- Currículo: Objetivos de Aprendizaje e indicadores de evaluación de los programas de estudio del
  Mineduc (curriculumnacional.cl).
- `supabase.js`: build UMD de @supabase/supabase-js 2.120.1 (licencia MIT).
