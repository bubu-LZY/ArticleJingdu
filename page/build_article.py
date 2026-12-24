# -*- coding: utf-8 -*-
"""把 article.source.html 引用的 dict.js 内联进去，生成单文件 article.html（纯静态，可直接双击打开 / 放到任意静态托管）。"""
import os, io

ROOT = os.path.dirname(os.path.abspath(__file__))

def main():
    html = io.open(os.path.join(ROOT, "article.source.html"), encoding="utf-8").read()
    js = io.open(os.path.join(ROOT, "dict.js"), encoding="utf-8").read().replace("</script", "<\\/script")
    tag = '<script src="dict.js"></script>'
    assert tag in html, tag
    html = html.replace(tag, "<script>\n" + js + "\n</script>")
    out = os.path.join(ROOT, "article.html")
    io.open(out, "w", encoding="utf-8", newline="\n").write(html)
    print("built %s (%d bytes)" % (out, os.path.getsize(out)))

if __name__ == "__main__":
    main()
