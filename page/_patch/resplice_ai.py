# -*- coding: utf-8 -*-
import io, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(root, "article.source.html")
blk = io.open(os.path.join(root, "_patch", "aiBlock.js"), encoding="utf-8").read()
s = io.open(p, encoding="utf-8").read()
start_marker = "/* =====================================================================\n   ===== 大模型（OpenAI Chat Completions 兼容）"
end_marker = "/* ===== 启动：恢复偏好 / 生词 / 上次的文章 ===== */"
i = s.index(start_marker); j = s.index(end_marker)
assert i < j
s = s[:i] + blk + "\n" + s[j:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("respliced aiBlock, file now", len(s))
