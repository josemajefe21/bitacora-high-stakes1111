# Vinculación GitHub ↔ Vercel (solo lectura)

Fecha: 2026-12-02

## Hallazgos

- Proyecto Vercel: `bitacora-high-stakes` (`prj_UCGloXsafF6AaZT9iSmvMrl7IZJO`)
- Dominio producción: `https://bitacora-high-stakes.vercel.app/`
- Repo vinculado: `josemajefe21/bitacora-high-stakes1111`, rama producción `main`
- Un push a `main` dispara deploy de producción
- Tras sincronizar `778639e`, el dominio público siguió sirviendo el deployment CLI del 2026-10-01 mientras el deploy de Git quedó Ready con alias `*-git-main-*`

## Acciones NO realizadas (requieren aprobación)

- No se promovió ningún deployment
- No se cambió el dominio
- No se fusionó `feat/workspace-colaborativo` a `main`
- No se desplegaron `firestore.rules` ni índices
