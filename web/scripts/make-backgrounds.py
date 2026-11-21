# Generates minimalist pharmaceutical line-art backgrounds (original artwork).
# Usage: python3 scripts/make-backgrounds.py public/bg
import math, sys
OUT = sys.argv[1]
C = '#169C9A'

def capsule(x, y, w=150, h=52, rot=-30, fill=True):
    r = h / 2
    return f'''<g transform="translate({x} {y}) rotate({rot})">
  <rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="{r}"/>
  {f'<path d="M0 {-h/2} H{w/2-r} A{r} {r} 0 0 1 {w/2-r} {h/2} H0 Z" fill="{C}" fill-opacity="0.10" stroke="none"/>' if fill else ''}
  <line x1="0" y1="{-h/2}" x2="0" y2="{h/2}"/>
  <path d="M{-w/2+r*0.7} {-h/2+h*0.28} Q{-w/2+r*0.9} {-h/2+h*0.12} {-w/2+r*1.6} {-h/2+h*0.12}" opacity="0.6"/>
</g>'''

def tablet(x, y, r=26, score=True, rot=20):
    return f'''<g transform="translate({x} {y}) rotate({rot})"><circle r="{r}"/><circle r="{r-6}" opacity="0.45"/>{f'<line x1="{-r+8}" y1="0" x2="{r-8}" y2="0"/>' if score else ''}</g>'''

def hexagon(cx, cy, s, aromatic=True, rot=0):
    pts = [(cx + s*math.cos(math.radians(60*i+30+rot)), cy + s*math.sin(math.radians(60*i+30+rot))) for i in range(6)]
    p = ' '.join(f'{a:.1f},{b:.1f}' for a, b in pts)
    return f'<polygon points="{p}"/>' + (f'<circle cx="{cx}" cy="{cy}" r="{s*0.55:.1f}" opacity="0.6"/>' if aromatic else ''), pts

def paracetamol(x, y, s=46, rot=0):
    h, pts = hexagon(x, y, s, True, rot)
    top = pts[4]; bot = pts[1]
    def ext(p, dx, dy): return (p[0]+dx, p[1]+dy)
    o = ext(top, 0, -s*0.9)
    n = ext(bot, 0, s*0.9); c = ext(n, s*0.8, s*0.45); o2 = ext(c, 0, s*0.85); me = ext(c, s*0.8, -s*0.45)
    g = h + f'<line x1="{top[0]:.1f}" y1="{top[1]:.1f}" x2="{o[0]:.1f}" y2="{o[1]:.1f}"/>'
    g += f'<text x="{o[0]-12:.1f}" y="{o[1]-8:.1f}" font-family="Fredoka, sans-serif" font-size="{s*0.42:.0f}" fill="{C}" stroke="none">OH</text>'
    g += f'<polyline points="{bot[0]:.1f},{bot[1]:.1f} {n[0]:.1f},{n[1]:.1f} {c[0]:.1f},{c[1]:.1f} {me[0]:.1f},{me[1]:.1f}"/>'
    g += f'<line x1="{c[0]-4:.1f}" y1="{c[1]:.1f}" x2="{o2[0]-4:.1f}" y2="{o2[1]:.1f}"/><line x1="{c[0]+4:.1f}" y1="{c[1]:.1f}" x2="{o2[0]+4:.1f}" y2="{o2[1]:.1f}"/>'
    g += f'<text x="{n[0]-26:.1f}" y="{n[1]+6:.1f}" font-family="Fredoka, sans-serif" font-size="{s*0.42:.0f}" fill="{C}" stroke="none">N</text>'
    g += f'<text x="{o2[0]-8:.1f}" y="{o2[1]+22:.1f}" font-family="Fredoka, sans-serif" font-size="{s*0.42:.0f}" fill="{C}" stroke="none">O</text>'
    return f'<g>{g}</g>'

def network(points, edges, r=6):
    g = ''.join(f'<line x1="{points[a][0]}" y1="{points[a][1]}" x2="{points[b][0]}" y2="{points[b][1]}"/>' for a, b in edges)
    g += ''.join(f'<circle cx="{x}" cy="{y}" r="{r if i % 3 else r+3}" fill="{C}" fill-opacity="0.12"/>' for i, (x, y) in enumerate(points))
    return f'<g>{g}</g>'

def dna(x, y, length=420, amp=34, turns=2.5, rot=-25):
    n = 80
    p1 = []; p2 = []; rungs = ''
    for i in range(n+1):
        t = i / n; px = t*length; ph = t*turns*2*math.pi
        p1.append(f'{px:.1f},{amp*math.sin(ph):.1f}'); p2.append(f'{px:.1f},{-amp*math.sin(ph):.1f}')
        if i % 5 == 0 and abs(math.sin(ph)) > 0.25:
            rungs += f'<line x1="{px:.1f}" y1="{amp*math.sin(ph):.1f}" x2="{px:.1f}" y2="{-amp*math.sin(ph):.1f}" opacity="0.55"/>'
    return f'<g transform="translate({x} {y}) rotate({rot})"><polyline points="{" ".join(p1)}"/><polyline points="{" ".join(p2)}"/>{rungs}</g>'

def flask(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})"><path d="M-18 -70 V-20 L-62 52 Q-68 66 -52 66 H52 Q68 66 62 52 L18 -20 V-70"/><line x1="-26" y1="-70" x2="26" y2="-70"/>
<path d="M-44 30 Q-20 18 0 30 T44 30 L56 52 Q60 60 50 60 H-50 Q-60 60 -56 52 Z" fill="{C}" fill-opacity="0.10" stroke="none"/><circle cx="-6" cy="40" r="5"/><circle cx="14" cy="22" r="3.5"/><circle cx="2" cy="6" r="2.5"/></g>'''

def magnifier(x, y, r=70):
    return f'<g transform="translate({x} {y})"><circle r="{r}"/><circle r="{r-10}" opacity="0.4"/><line x1="{r*0.72:.0f}" y1="{r*0.72:.0f}" x2="{r*1.55:.0f}" y2="{r*1.55:.0f}" stroke-width="7"/></g>'

def pulse(x, y, w=520):
    pts = [(0,0),(w*0.30,0),(w*0.36,-34),(w*0.42,40),(w*0.48,-70),(w*0.54,30),(w*0.58,0),(w,0)]
    return f'<polyline transform="translate({x} {y})" points="{" ".join(f"{a:.0f},{b:.0f}" for a,b in pts)}"/>'

def bottle(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})"><rect x="-46" y="-60" width="92" height="130" rx="14"/><rect x="-54" y="-92" width="108" height="34" rx="8" fill="{C}" fill-opacity="0.10"/>
<line x1="-54" y1="-82" x2="54" y2="-82" opacity="0.5"/><rect x="-34" y="-22" width="68" height="58" rx="6" opacity="0.7"/><line x1="0" y1="-10" x2="0" y2="24"/><line x1="-17" y1="7" x2="17" y2="7"/></g>'''

def blister(x, y, rot=12):
    cells = ''.join(f'<rect x="{-84+i*58}" y="{-50+j*56}" width="44" height="40" rx="20" fill="{C}" fill-opacity="{0.10 if (i+j)%2 else 0}"/>' for i in range(3) for j in range(2))
    return f'<g transform="translate({x} {y}) rotate({rot})"><rect x="-100" y="-66" width="200" height="132" rx="14"/>{cells}</g>'

def document(x, y, rot=-6):
    lines = ''.join(f'<line x1="-46" y1="{-40+i*18}" x2="{46 if i%3 else 20}" y2="{-40+i*18}" opacity="0.6"/>' for i in range(6))
    return f'<g transform="translate({x} {y}) rotate({rot})"><path d="M-66 -92 H40 L66 -66 V92 H-66 Z"/><path d="M40 -92 V-66 H66" />{lines}<circle cx="30" cy="66" r="14"/><path d="M23 66 l5 5 l10 -11"/></g>'

def chart(x, y):
    bars = ''.join(f'<rect x="{i*34}" y="{-h}" width="22" height="{h}" rx="4" fill="{C}" fill-opacity="0.10"/>' for i, h in enumerate([40, 70, 55, 95, 120]))
    return f'<g transform="translate({x} {y})"><line x1="-14" y1="0" x2="176" y2="0"/><line x1="-14" y1="0" x2="-14" y2="-150"/>{bars}<polyline points="11,-60 45,-90 79,-75 113,-118 147,-140" stroke-width="2.5"/><circle cx="147" cy="-140" r="5" fill="{C}"/></g>'

def shield(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})"><path d="M0 -96 L-76 -66 V-8 C-76 46 -40 86 0 102 C40 86 76 46 76 -8 V-66 Z"/><path d="M0 -80 L-60 -56 V-8 C-60 36 -32 70 0 84 C32 70 60 36 60 -8 V-56 Z" fill="{C}" fill-opacity="0.08" opacity="0.6"/>
<rect x="-12" y="-40" width="24" height="70" rx="4"/><rect x="-35" y="-17" width="70" height="24" rx="4"/></g>'''

def dots(seed, n, x0, y0, x1, y1):
    import random; rnd = random.Random(seed)
    return ''.join(f'<circle cx="{rnd.uniform(x0,x1):.0f}" cy="{rnd.uniform(y0,y1):.0f}" r="{rnd.choice([2.5,3,4])}" fill="{C}" stroke="none" opacity="0.7"/>' for _ in range(n))

def svg(body, w=1440, h=900):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice">
<g fill="none" stroke="{C}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
{body}
</g></svg>'''

net_r = network([(1330,560),(1390,640),(1300,690),(1240,620),(1395,740)], [(0,1),(1,2),(2,3),(3,0),(1,4)])
scenes = {
  # Home / default: capsules, paracetamol, tablets, DNA, flask, heartbeat
  'molecules': svg(
    capsule(1250, 150, 190, 66, -32) + paracetamol(1110, 300, 44) + tablet(1385, 300, 30) + tablet(1335, 400, 22, False) +
    dots(1, 14, 960, 40, 1420, 460) + net_r +
    dna(30, 820, 430, 32, 2.5, -28) + capsule(150, 560, 110, 40, 25) + flask(360, 790, 0.95) + tablet(70, 330, 22) +
    pulse(880, 850, 520) + dots(2, 10, 20, 480, 460, 880)),
  # Investigations, review, watchlist: magnifier over molecule, chart, document check
  'research': svg(
    magnifier(1200, 200, 92) + paracetamol(1200, 200, 34) + capsule(1380, 420, 120, 44, 40) + tablet(1030, 90, 22) +
    dots(3, 12, 980, 40, 1420, 480) +
    chart(70, 830) + document(400, 760, -8) + capsule(120, 560, 100, 36, -20) + dots(4, 10, 20, 500, 480, 880) +
    pulse(900, 860, 500)),
  # Evidence, medicine profiles, data: bottle, blister pack, document, molecules
  'library': svg(
    bottle(1260, 210, 1.05) + blister(1080, 120, -14) + tablet(1400, 380, 26) + capsule(1150, 380, 120, 42, 18) +
    dots(5, 12, 980, 40, 1420, 480) + net_r +
    document(130, 740, 6) + paracetamol(380, 700, 38, 0) + tablet(90, 510, 22, False) + dots(6, 10, 20, 480, 480, 880) +
    pulse(880, 860, 520)),
  # Organisation & administration: shield, team network, capsule
  'shield': svg(
    shield(1240, 220, 1.15) + capsule(1060, 110, 110, 40, -20) + tablet(1390, 420, 24) + dots(7, 12, 980, 40, 1420, 480) +
    network([(80,620),(190,560),(300,640),(210,740),(90,800),(360,800)], [(0,1),(1,2),(2,3),(3,0),(3,4),(2,5),(3,5)], 9) +
    capsule(420, 520, 100, 36, 30) + dots(8, 10, 20, 460, 480, 880) + pulse(880, 860, 520)),
}
for name, body in scenes.items():
    open(f'{OUT}/{name}.svg', 'w').write(body)
# Light-on-teal variant for the sign-in panel
open(f'{OUT}/auth.svg', 'w').write(scenes['molecules'].replace(C, '#FFFFFF'))
print('ok', list(scenes))

# Portrait compositions for the two halves of the sign-in page (720×900).
side = svg(capsule(560, 150, 170, 60, -30) + tablet(470, 250, 22) + paracetamol(560, 520, 42) + flask(645, 335, 0.62) +
           dna(-20, 760, 320, 24, 2, -12) + tablet(600, 730, 20, False) + dots(11, 16, 380, 60, 700, 880), 720, 900)
open(f'{OUT}/auth.svg', 'w').write(side.replace(C, '#FFFFFF'))
form = svg(blister(590, 110, -14) + capsule(110, 120, 120, 42, 25) + tablet(660, 330, 24) + paracetamol(110, 640, 40) +
           bottle(600, 760, 0.85) + pulse(150, 850, 360) + dots(12, 14, 20, 40, 700, 880), 720, 900)
open(f'{OUT}/auth-form.svg', 'w').write(form)
print('auth scenes ok')
