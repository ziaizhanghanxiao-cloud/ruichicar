import json, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
p = r"C:\Users\ziaiz\Desktop\design\rich-millet\assets-src\manifest.json"
d = json.load(open(p, encoding="utf-8"))
print("store", d["store"])
for b in d["vehicleBrands"]:
    print("brand", b["name"], b.get("nameEn"), [m["name"] for m in b["models"]])
print("productBrands", [b["name"] for b in d["productBrands"]])
for t in d["serviceTypes"]:
    print("type", t["name"], repr(t["slogan"]), len(t["brands"]))
pr = d["products"][0]
print("product", pr["name"], pr["price"], pr["serviceType"], pr["brand"], len(pr["cases"]), len(pr["specs"]), len(pr["detailBlocks"]))
print("tips", pr["tips"][:40])
for s in pr["specs"]:
    print("  spec", s["label"], "|", s["value"])
print("relatedBlocks", pr["relatedBlocks"])
print("first detail blocks", pr["detailBlocks"][:2])
