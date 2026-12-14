import json, math

SRC = "/private/tmp/claude-502/s/398746615917/scratchpad/states-10m.json"
OUT = "/Users/ibrohimrahmat/Truckmates v2/src/ui/directions/usa.ts"

topo = json.load(open(SRC))
sx, sy = topo["transform"]["scale"]
tx, ty = topo["transform"]["translate"]

# TopoJSON arcs are delta encoded; walk each one back to absolute lon/lat.
arcs = []
for arc in topo["arcs"]:
    x = y = 0
    pts = []
    for dx, dy in arc:
        x += dx; y += dy
        pts.append((x * sx + tx, y * sy + ty))
    arcs.append(pts)

def ring(idxs):
    out = []
    for i in idxs:
        a = arcs[~i][::-1] if i < 0 else arcs[i]
        out.extend(a[1:] if out else a)
    return out

# Albers equal-area conic, the projection the lower 48 is always drawn in.
# Anything else and the country looks subtly wrong to anyone who lives there.
P1, P2, P0, L0 = math.radians(29.5), math.radians(45.5), math.radians(37.5), math.radians(-96.0)
n = (math.sin(P1) + math.sin(P2)) / 2
C = math.cos(P1) ** 2 + 2 * n * math.sin(P1)
R0 = math.sqrt(C - 2 * n * math.sin(P0)) / n

def project(lon, lat):
    t = n * (math.radians(lon) - L0)
    r = math.sqrt(C - 2 * n * math.sin(math.radians(lat))) / n
    # Albers is derived with y running north. SVG runs y down the screen, so
    # it is negated here; without this the country comes out upside down and
    # Laredo sits north of Dallas.
    return (r * math.sin(t), -(R0 - r * math.cos(t)))

SKIP = {"02", "15", "60", "66", "69", "72", "78"}  # Alaska, Hawaii, territories
shapes = []
for geom in topo["objects"]["states"]["geometries"]:
    if geom["id"] in SKIP:
        continue
    polys = geom["arcs"] if geom["type"] == "MultiPolygon" else [geom["arcs"]]
    for poly in polys:
        for r in poly:
            pts = [project(lon, lat) for lon, lat in ring(r)]
            if len(pts) > 3:
                shapes.append(pts)

xs = [p[0] for s in shapes for p in s]; ys = [p[1] for s in shapes for p in s]
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
W, H, PAD = 1000.0, 620.0, 8.0
k = min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0))
ox = (W - k * (x1 - x0)) / 2 - k * x0
oy = (H - k * (y1 - y0)) / 2 - k * y0

def place(p):
    return (p[0] * k + ox, p[1] * k + oy)

# Drop points that add nothing at the size this is drawn: the map is 1000
# units wide on screen, so detail below ~1.6 units is invisible and is only
# bytes the visitor pays for.
EPS = 1.6
def thin(pts):
    out = [pts[0]]
    for p in pts[1:-1]:
        lx, ly = out[-1]
        if (p[0] - lx) ** 2 + (p[1] - ly) ** 2 >= EPS * EPS:
            out.append(p)
    out.append(pts[-1])
    return out

def to_path(pts):
    pts = thin([place(p) for p in pts])
    if len(pts) < 4:
        return ""
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for x, y in pts[1:]:
        d += f"L{x:.1f} {y:.1f}"
    return d + "Z"

paths = [d for d in (to_path(s) for s in shapes) if d]

CITIES = {
    "Dallas": (32.7767, -96.7970), "Atlanta": (33.7490, -84.3880),
    "Memphis": (35.1495, -90.0490), "Chicago": (41.8781, -87.6298),
    "Laredo": (27.5306, -99.4803), "KansasCity": (39.0997, -94.5786),
    "Fresno": (36.7378, -119.7871), "Denver": (39.7392, -104.9903),
    "Savannah": (32.0809, -81.0912), "Columbus": (39.9612, -82.9988),
    "Lakeland": (28.0395, -81.9498), "Charlotte": (35.2271, -80.8431),
    "Shreveport": (32.5252, -93.7502), "Birmingham": (33.5186, -86.8104),
    "Denison": (33.7557, -96.5367),
}
cities = {k2: tuple(round(v2, 1) for v2 in place(project(lo, la))) for k2, (la, lo) in CITIES.items()}

body = f'''// GENERATED — scripts/mkmap.py, from us-atlas states-10m (US Census TIGER,
// public domain). Albers equal-area conic, lower 48, decimated to the size it
// is actually drawn at. Regenerate rather than hand-editing.
//
// This is here because the market leaders all lean on a large photograph and
// TruckMates has none to lean on. A real map of the country, with a carrier's
// own lanes on it, says something a stock photograph of a truck never does:
// this is where your trucks are.

export const US_VIEWBOX = "0 0 {int(W)} {int(H)}";

export const US_STATES: readonly string[] = [
{chr(10).join('  ' + json.dumps(p) + ',' for p in paths)}
];

export const CITY: Record<string, readonly [number, number]> = {{
{chr(10).join(f'  {k2}: [{v2[0]}, {v2[1]}],' for k2, v2 in cities.items())}
}};
'''
open(OUT, "w").write(body)
print("paths:", len(paths), "| kb:", round(len(body) / 1024, 1))
