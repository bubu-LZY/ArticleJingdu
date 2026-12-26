# -*- coding: utf-8 -*-
"""把 article.source.html 引用的 doclibs.js / dict.js 与两个 agent 模块内联进去，
生成单文件 article.html（纯静态，可直接双击打开 / 放到任意静态托管）。"""
import os, io

ROOT = os.path.dirname(os.path.abspath(__file__))

def main():
    html = io.open(os.path.join(ROOT, "article.source.html"), encoding="utf-8").read()
    for name, marker in (("agent_docs.js", "/*__AGENT_DOCS__*/"), ("agent_web.js", "/*__AGENT_WEB__*/")):
        js = io.open(os.path.join(ROOT, name), encoding="utf-8").read().replace("</script", "<\\/script")
        assert marker in html, marker
        html = html.replace(marker, "\n" + js + "\n", 1)
    for name in ("doclibs.js", "dict.js"):
        js = io.open(os.path.join(ROOT, name), encoding="utf-8").read().replace("</script", "<\\/script")
        tag = '<script src="%s"></script>' % name
        assert tag in html, tag
        html = html.replace(tag, "<script>\n" + js + "\n</script>")
    out = os.path.join(ROOT, "article.html")
    io.open(out, "w", encoding="utf-8", newline="\n").write(html)
    print("built %s (%d bytes)" % (out, os.path.getsize(out)))

if __name__ == "__main__":
    main()
