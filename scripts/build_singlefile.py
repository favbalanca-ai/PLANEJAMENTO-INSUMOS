#!/usr/bin/env python3
"""Gera app/planejamento_app.html: versão autocontida (HTML+CSS+JS+dados em 1 arquivo),
que abre direto no navegador sem servidor. Uso: python3 scripts/build_singlefile.py
"""
import os, re
A = "app"
# v430: index.html carrega styles.css?v=<APP_VERSION> e app.js?v=<APP_VERSION> — aqui o número é alinhado com o app.js
_js0 = open(os.path.join(A, "app.js"), encoding="utf-8").read()
_m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", _js0)
APP_VER = _m.group(1) if _m else ""
_idx_path = os.path.join(A, "index.html")
_idx = open(_idx_path, encoding="utf-8").read()
_idx2 = re.sub(r'(styles\.css|app\.js)\?v=[^"\']+', lambda mm: f"{mm.group(1)}?v={APP_VER}", _idx)
if _idx2 != _idx:
    open(_idx_path, "w", encoding="utf-8").write(_idx2)
    print(f"OK -> {_idx_path} (?v={APP_VER})")
html = _idx2
css  = open(os.path.join(A, "styles.css"), encoding="utf-8").read()
js   = open(os.path.join(A, "app.js"), encoding="utf-8").read()
data = open(os.path.join(A, "data.json"), encoding="utf-8").read()

# embute os dados e dispensa o fetch
js = js.replace("fetch('data.json').then(r=>r.json())", "Promise.resolve(window.__DATA__)")
js = "window.__DATA__=" + data + ";\n" + js
# limites dos talhões (contornos) publicados com o app
lim_path = os.path.join(A, "limites.json")
lim = open(lim_path, encoding="utf-8").read().strip() if os.path.exists(lim_path) else "{}"
LIM_FETCH = "fetch('limites.json',{cache:'no-store'}).then(r=>r.json())"
assert LIM_FETCH in js, "app.js: carregador de limites.json não encontrado"
js = js.replace(LIM_FETCH, "Promise.resolve(window.__LIMITES__||{})")
js = "window.__LIMITES__=" + lim + ";\n" + js

CSS_LOADER = f'<link rel="stylesheet" href="styles.css?v={APP_VER}">'
JS_LOADER  = f'<script src="app.js?v={APP_VER}"></script>'
assert CSS_LOADER in html and JS_LOADER in html, "index.html: carregadores de CSS/JS não encontrados"
html = html.replace(CSS_LOADER, f"<style>\n{css}\n</style>")
html = html.replace(JS_LOADER, f"<script>\n{js}\n</script>")

out = os.path.join(A, "planejamento_app.html")
open(out, "w", encoding="utf-8").write(html)
print(f"OK -> {out} ({os.path.getsize(out)} bytes)")

# version.json: o app compara com a própria APP_VERSION ao abrir e, se a publicada for mais nova,
# se atualiza sozinho (sem depender de nenhum cache do aparelho)
import re, json
m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", open(os.path.join(A, "app.js"), encoding="utf-8").read())
ver = m.group(1) if m else ""
vp = os.path.join(A, "version.json")
open(vp, "w", encoding="utf-8").write(json.dumps({"version": ver}) + "\n")
print(f"OK -> {vp} ({ver})")
