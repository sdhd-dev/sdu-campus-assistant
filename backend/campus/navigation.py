"""Navigation references come from inventory, never from generated prose or room numbering."""
def navigation_target(item):
    kind = item.get("type")
    if kind == "service":
        return navigation_target(item["room"]) if item.get("room") else None
    if kind == "room" and item.get("id"):
        return {"type": "room", "id": item["id"], "label": item["code"], "room_code": item["code"]}
    if kind == "block" and item.get("code"):
        return {"type": "block", "code": item["code"], "label": item.get("name") or item["code"]}
    if kind == "place" and item.get("id") and (item.get("map_available") or item.get("block")):
        return {"type": "place", "id": item["id"], "label": item["name"], "room_code": item.get("room_code")}
    return None


def attach_navigation(result):
    targets = []
    for item in result.get("results", []):
        if item.get("type") == "person":
            for office in item.get("offices", []):
                if office.get("room"):
                    target = navigation_target({"type": "room", **office["room"]})
                    target["label"] = item["name"] + " — " + office["source_room"]
                    targets.append(target)
        elif target := navigation_target(item):
            targets.append(target)
    seen = set()
    result["navigation_targets"] = []
    for target in targets:
        key = (target["type"], target.get("id"), target.get("code"))
        if key not in seen:
            result["navigation_targets"].append(target)
            seen.add(key)
    return result


def faq_navigation_targets(reply, entries):
    """Only link an existing location named in BOTH the grounded answer and its evidence."""
    from .places import places_queryset, place_data
    from .conversation import normal
    answer = normal(reply)
    evidence = normal(" ".join(e.title + " " + e.body for e in entries))
    targets = []
    import re
    for place in places_queryset().order_by("pk")[:500]:
        aliases = [place.name, *place.aliases]
        if any(len(normal(alias)) >= 4 and all(re.search(r"(?<!\w)" + re.escape(normal(alias)) + r"(?!\w)", text)
               for text in (answer, evidence)) for alias in aliases):
            target = navigation_target(place_data(place))
            if target:
                targets.append(target)
    return targets[:5]
