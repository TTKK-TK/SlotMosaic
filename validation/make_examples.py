"""Rebuild three fictional campus timetables. Inputs contain no personal records."""

import argparse
from copy import deepcopy
import json
from pathlib import Path

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


def room(code, name, seats, tags, blocked=()):
    return {"id": code, "name": name, "capacity": seats, "tags": tags.split(),
            "blocked": [{"day": d, "period": p} for d, p in blocked]}


def meeting(code, name, duration, size, groups, teachers, required, home, times, preferred="", penalty=0):
    day, start, room_id = home
    entry = {
        "id": code, "name": name, "duration": duration, "size": size, "groups": groups.split(),
        "teachers": teachers.split(), "requires": required.split(),
        "slots": [{"day": d, "start": p, "cost": cost} for d, p, cost in times],
        "baseline": {"day": day, "start": start, "room": room_id},
    }
    if preferred:
        entry.update(preferredRooms=preferred.split(), roomPenalty=penalty)
    return entry


def campus():
    return {
        "version": 1, "name": "棱镜工坊开放周", "calendarId": "prism-open-week", "days": ["周一", "周二", "周三"],
        "periods": [
            {"start": "09:00", "end": "09:45"}, {"start": "09:50", "end": "10:35"},
            {"start": "10:40", "end": "11:25"}, {"start": "11:30", "end": "12:15"},
        ],
        "rooms": [
            room("prism", "光学校准室", 24, "optics dark screen"),
            room("ink", "印刷工坊", 18, "print sink bench"),
            room("studio", "制图教室", 36, "desk screen"),
            room("forum", "阶梯展演厅", 52, "desk screen stage"),
            room("yard", "屋顶观察台", 28, "field bench", [(2, 0)]),
        ],
        "meetings": [
            meeting("darkbox", "暗箱与光路", 2, 18, "晨星组", "光学校准席", "optics dark",
                    (0, 0, "prism"), [(0, 0, 0), (0, 2, 4)]),
            meeting("pinhole", "针孔标定", 1, 20, "晨星组", "光学校准席", "optics",
                    (0, 2, "prism"), [(0, 2, 0), (1, 0, 2)]),
            meeting("lenses", "透镜比对图谱", 1, 18, "晨星组", "镜片绘测席", "optics",
                    (1, 0, "prism"), [(1, 0, 0), (1, 1, 4), (1, 2, 3), (2, 0, 0)]),
            meeting("sundial", "日影刻度试验", 1, 16, "晨星组", "镜片绘测席", "optics",
                    (2, 0, "prism"), [(2, 0, 0), (2, 1, 0)]),
            meeting("terrain", "地纹制图", 1, 30, "潮汐组", "制图教学席", "desk screen",
                    (0, 0, "forum"), [(0, 0, 1), (0, 1, 0), (2, 3, 0)], "studio", 2),
            meeting("typeset", "手排铅字", 2, 16, "木纹组", "版画教学席", "print sink",
                    (0, 0, "ink"), [(0, 0, 0), (1, 2, 1), (2, 1, 2)]),
            meeting("binding", "书脊装订", 2, 18, "木纹组", "版画教学席", "bench",
                    (0, 2, "ink"), [(0, 2, 0), (1, 0, 1), (2, 2, 1)], "ink", 2),
            meeting("echo", "回声地图", 1, 44, "潮汐组 灯塔组", "制图教学席", "stage",
                    (0, 1, "forum"), [(0, 1, 0), (1, 3, 2), (2, 0, 1)]),
            meeting("facets", "折面灯罩", 2, 25, "星图组", "造型教学席", "desk",
                    (0, 1, "studio"), [(0, 1, 0), (1, 2, 1), (2, 0, 1)], "studio", 2),
            meeting("earth", "露台土色采集", 1, 24, "禾苗组", "田野教学席", "field",
                    (0, 1, "yard"), [(0, 1, 0), (1, 0, 2), (2, 0, 0)]),
            meeting("sound", "环境声谱", 2, 40, "潮汐组", "制图教学席 声音教学席", "stage",
                    (1, 0, "forum"), [(1, 0, 0), (0, 2, 2), (2, 1, 1)]),
            meeting("grid", "方格编织", 2, 24, "星图组", "造型教学席", "desk",
                    (1, 0, "studio"), [(1, 0, 0), (0, 2, 1), (2, 0, 1)], "studio", 1),
            meeting("pigment", "矿颜混色", 2, 16, "木纹组", "版画教学席", "sink bench",
                    (1, 1, "ink"), [(1, 1, 0), (0, 2, 2), (2, 0, 1)]),
            meeting("wind", "屋顶风向测量", 1, 25, "禾苗组", "田野教学席", "field",
                    (1, 2, "yard"), [(1, 2, 0), (0, 3, 1), (2, 1, 2)]),
            meeting("fold", "折页展台", 2, 30, "潮汐组", "制图教学席", "desk screen",
                    (2, 1, "studio"), [(2, 1, 0), (0, 2, 1), (1, 2, 2)], "studio", 1),
            meeting("walk", "声音走读展", 2, 50, "灯塔组", "声音教学席", "stage",
                    (2, 2, "forum"), [(2, 2, 0), (1, 2, 1), (0, 0, 2)]),
        ],
    }


def fixtures():
    normal = campus()
    closed = deepcopy(normal)
    closed["name"] = "棱镜工坊开放周 · 周一光学校准室维修"
    closed["rooms"][0]["blocked"].append({"day": 0, "period": 1})
    impossible = {
        "version": 1, "name": "潮汐组三场工作坊", "days": ["周五"],
        "periods": normal["periods"][:2],
        "rooms": [room("east", "东教室", 24, "desk"), room("west", "西教室", 24, "desk")],
        "meetings": [],
    }
    for code, name, tutor in [("map", "水尺读图", "读图教学席"), ("fold", "堤线折纸", "折纸教学席"), ("log", "潮位记谱", "记谱教学席")]:
        course = meeting(code, name, 1, 12, "潮汐组", tutor, "desk", (0, 0, "east"), [(0, 0, 0), (0, 1, 0)])
        del course["baseline"]
        impossible["meetings"].append(course)
    return {"campus": normal, "disruption": closed, "impossible": impossible}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    for name, data in fixtures().items():
        target = EXAMPLES / f"{name}.json"
        serialized = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        if check:
            if target.read_text(encoding="utf-8") != serialized:
                raise SystemExit(f"Stale fixture: {target.name}")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(serialized.encode("utf-8"))


if __name__ == "__main__":
    main()
