#!/usr/bin/env python3
"""
Builds the Hyperlocal areas for Mala.chat.

The world is cut into hexagons about 3 km wide (H3 size 6). Where fewer than 50,000 people live in a
hexagon, neighbouring hexagons are merged into one bigger area (H3 size 5, then 4, then 3) until it has
50,000. Each area is named after the best-known place inside it (GeoNames), for example "Kankarbagh area".

Inputs (download them yourself, see README.md):
  --population  Kontur Population for India, H3 size 8: a .gpkg file (or a .csv with columns h3,population)
  --places      GeoNames India dump (IN.txt), optional. Without it areas are named by a short code.

Outputs, in --out:
  localities.csv   one row per area  -> table public.localities
  hex_cells.csv    one row per 3 km hexagon -> table public.hex_cells

Needs: pip install h3
"""
import argparse, csv, math, os, sqlite3, sys, uuid
from collections import defaultdict
import h3

BASE_RES = 6
TOP_RES = 3


def read_population(path):
    """Returns {size-8 cell: people}."""
    if path.endswith('.csv'):
        with open(path, newline='') as f:
            return {r['h3']: float(r['population']) for r in csv.DictReader(f)}
    db = sqlite3.connect(path)
    table = None
    for (name,) in db.execute("select table_name from gpkg_contents"):
        cols = [c[1].lower() for c in db.execute(f'pragma table_info("{name}")')]
        if 'h3' in cols and 'population' in cols:
            table = name
            break
    if not table:
        sys.exit('Could not find a table with h3 and population columns in ' + path)
    out = {}
    for cell, people in db.execute(f'select h3, population from "{table}"'):
        if people and people > 0:
            out[cell] = float(people)
    return out


def to_base(pop8):
    """People per size-6 hexagon."""
    pop6 = defaultdict(float)
    for cell, people in pop8.items():
        res = h3.get_resolution(cell)
        pop6[cell if res == BASE_RES else h3.cell_to_parent(cell, BASE_RES)] += people
    return pop6


def merge(pop6, min_pop):
    """Returns {area cell: set of size-6 cells}. Every size-6 cell ends up in exactly one area."""
    areas = {}
    left = dict(pop6)
    for cell, people in list(left.items()):
        if people >= min_pop:
            areas[cell] = {cell}
            del left[cell]
    for res in range(BASE_RES - 1, TOP_RES - 1, -1):
        groups = defaultdict(lambda: [set(), 0.0])
        for cell, people in left.items():
            g = groups[h3.cell_to_parent(cell, res)]
            g[0].add(cell)
            g[1] += people
        for parent, (cells, people) in groups.items():
            if people >= min_pop or res == TOP_RES:
                areas[parent] = cells
                for c in cells:
                    del left[c]
    assert not left
    return areas


def read_places(path):
    """GeoNames populated places: [(name, lat, lng, people)]."""
    places = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            p = line.rstrip('\n').split('\t')
            if len(p) < 15 or p[6] != 'P':
                continue
            try:
                places.append((p[1], float(p[4]), float(p[5]), int(p[14] or 0)))
            except ValueError:
                pass
    return places


def km(lat1, lng1, lat2, lng2):
    x = math.radians(lng2 - lng1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6371 * math.hypot(x, y)


def name_areas(areas, pop6, places):
    """Gives each area a (city, name). Names are unique inside a city."""
    by_cell = defaultdict(list)
    for pl in places:
        by_cell[h3.latlng_to_cell(pl[1], pl[2], BASE_RES)].append(pl)
    big = [pl for pl in places if pl[3] >= 100000] or [pl for pl in places if pl[3] >= 10000]
    big_cell = defaultdict(list)
    for pl in big:
        big_cell[h3.latlng_to_cell(pl[1], pl[2], 4)].append(pl)

    def nearest(cell6, pool, rings):
        found = []
        for ring in range(rings + 1):
            for c in h3.grid_ring(cell6, ring):
                found += pool.get(c, [])
            if found:
                break
        return found

    used = defaultdict(set)
    out = {}
    for area, cells in sorted(areas.items(), key=lambda kv: -sum(pop6[c] for c in kv[1])):
        total = sum(pop6[c] for c in cells)
        lat = sum(h3.cell_to_latlng(c)[0] * pop6[c] for c in cells) / total
        lng = sum(h3.cell_to_latlng(c)[1] * pop6[c] for c in cells) / total
        centre = h3.latlng_to_cell(lat, lng, BASE_RES)
        inside = [pl for c in cells for pl in by_cell.get(c, [])]
        pool = inside or nearest(centre, by_cell, 4)
        if pool:
            best = max(pool, key=lambda pl: (pl[3], -km(lat, lng, pl[1], pl[2])))
            if not inside:
                best = min(pool, key=lambda pl: km(lat, lng, pl[1], pl[2]))
            base = best[0]
        else:
            base = None
        cities = nearest(h3.latlng_to_cell(lat, lng, 4), big_cell, 3)
        city = min(cities, key=lambda pl: km(lat, lng, pl[1], pl[2]))[0] if cities else (base or 'India')
        label = (base + ' area') if base else 'Area ' + area[:9]
        name, n = label, 1
        while name.lower() in used[city.lower()]:
            n += 1
            name = f'{label} {n}'
        used[city.lower()].add(name.lower())
        out[area] = (city, name, lat, lng, round(total))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--population', required=True)
    ap.add_argument('--places')
    ap.add_argument('--out', default='out')
    ap.add_argument('--min-pop', type=int, default=50000)
    a = ap.parse_args()

    pop6 = to_base(read_population(a.population))
    areas = merge(pop6, a.min_pop)
    names = name_areas(areas, pop6, read_places(a.places) if a.places else [])

    os.makedirs(a.out, exist_ok=True)
    ids = {area: str(uuid.uuid4()) for area in areas}
    with open(os.path.join(a.out, 'localities.csv'), 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['id', 'city', 'name', 'lat', 'lng', 'radius_m', 'needs_check', 'area_cell', 'area_res', 'population'])
        for area in areas:
            city, name, lat, lng, people = names[area]
            w.writerow([ids[area], city, name, round(lat, 5), round(lng, 5), 2500, 'false', area, h3.get_resolution(area), people])
    with open(os.path.join(a.out, 'hex_cells.csv'), 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['cell', 'locality_id'])
        for area, cells in areas.items():
            for c in sorted(cells):
                w.writerow([c, ids[area]])

    sizes = defaultdict(int)
    for area in areas:
        sizes[h3.get_resolution(area)] += 1
    print(f'{len(pop6)} populated 3 km hexagons -> {len(areas)} areas')
    for res in sorted(sizes, reverse=True):
        print(f'  size {res}: {sizes[res]} areas')
    small = sum(1 for area, cells in areas.items() if sum(pop6[c] for c in cells) < a.min_pop)
    print(f'  below {a.min_pop}: {small} (only at the coarsest level, remote land)')


if __name__ == '__main__':
    main()
