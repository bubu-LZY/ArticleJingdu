# -*- coding: utf-8 -*-
import io, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(root, "article.source.html")
css = io.open(os.path.join(root, "_patch", "design.css"), encoding="utf-8").read()
s = io.open(p, encoding="utf-8").read()
a = s.index("<style>") + len("<style>")
b = s.index("</style>")
s2 = s[:a] + "\n" + css.strip() + "\n" + s[b:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s2)
print("replaced css: old", b - a, "chars -> new", len(css), "file now", len(s2))
