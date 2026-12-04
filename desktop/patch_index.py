#!/usr/bin/env python3
"""Builds app/index.html from the web game's index.html (../Critical-Thinking-Game/index.html).
Usage: python3 patch_index.py path/to/index.html
Only small, additive hooks are applied; all game logic stays the same as the web version."""
import sys, re
src = open(sys.argv[1], encoding="utf-8").read()
def sub(old, new, count=1):
    global src
    assert src.count(old) >= 1, "pattern not found: " + old[:60]
    src = src.replace(old, new, count)

# 1. bundled fonts instead of Google Fonts (works offline)
sub('<link rel="preconnect" href="https://fonts.googleapis.com">\n', '')
sub('<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">',
    '<link rel="stylesheet" href="fonts/fonts.css">')
# 2. desktop layer
sub('</style>\n</head>', '</style>\n<link rel="stylesheet" href="desktop.css">\n</head>')
sub('</body>', '<script src="desktop.js"></script>\n</body>')
# 3. lecture videos supplied by the desktop shell (userData/videos or bundled videos/)
sub('const DEMO_SECONDS=8;', 'const DEMO_SECONDS=8;\n(window.ctgDesktop&&window.ctgDesktop.videos||[]).forEach((u,i)=>{if(u&&LECTURES[i])LECTURES[i].src=u});')
# 4. stage attribute for desktop CSS
sub('function render(){rail();', 'function render(){document.body.dataset.stage=S.stage;rail();')
# 5. hook for the desktop shell (menu actions, results export, backup import)
sub('addEventListener("resize",()=>{if(S.stage===3)setFan()});\nrender();',
    'addEventListener("resize",()=>{if(S.stage===3)setFan()});\n'
    'window.CTG={Q,TAGS,SKILLS,STAGES,state:()=>S,isRight,optText,correctKey,\n'
    '  act:a=>{const b=document.createElement("button");b.dataset.act=a;b.style.display="none";document.body.appendChild(b);b.click();b.remove()}};\n'
    'render();')
open("app/index.html", "w", encoding="utf-8").write(src)
print("app/index.html written,", len(src), "bytes")
