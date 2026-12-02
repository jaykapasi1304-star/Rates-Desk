h=open('/home/claude/work/index.html').read()
i=h.rindex('\n})();')
open('/home/claude/work/index_test.html','w').write(h[:i]+'\nwindow.__ev = s => eval(s);'+h[i:])
print('test build ok')
