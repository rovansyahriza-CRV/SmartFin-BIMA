# Membuat latihan/index.html dari ../index.html (SmartFin asli) untuk aplikasi latihan.
# Pakai: python build_index.py ../index.html index.html
import re, sys
src = open(sys.argv[1], encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in src else '\n'
V = '4'   # naikkan setiap file latihan berubah (cache-bust)
def fix(m):
    attr, q, val = m.group(1), m.group(2), m.group(3)
    if re.match(r'^(https?:|#|javascript:|data:|mailto:|tel:|/|\.\./)', val): return m.group(0)
    return f'{attr}={q}../{val}{q}'
s = re.sub(r'\b(src|href)=(["\'])([^"\']+)\2', fix, src)
m = re.search(r'<script src="\.\./app\.js[^"]*"></script>', s)
assert m, 'tag app.js tidak ditemukan'
before = nl.join(f'<script src="{f}?v={V}"></script>' for f in ['latihan-config.js', 'fin-latihan.js', 'fin-latihan-m1.js', 'fin-latihan-m2.js', 'fin-latihan-m3.js', 'fin-latihan-m4.js'])
after = f'<script src="fin-latihan-ui.js?v={V}"></script>'
s = s[:m.start()] + before + nl + m.group(0) + nl + after + s[m.end():]
s = re.sub(r'<link rel="manifest"[^>]*>\s*', '', s)
s = re.sub(r'<title>([^<]*)</title>', r'<title>LATIHAN · \1</title>', s, count=1)
open(sys.argv[2], 'w', encoding='utf-8', newline='').write(s)
print('ok', sys.argv[2])
