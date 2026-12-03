import re,sys
shell=open('shell.html').read()
eng=open('engine.js').read()+'\n'+'\n'.join(open(f).read() for f in ['rd_core.js','rd_data.js','rd_vol.js','rd_book.js','rd_xva.js','rd_fund.js','rd_life.js','rd_feed.js','rd_model.js','rd_mdesk.js','rd_var.js'])
mods=['app_core.js','dui_o.js','mod_curves.js','mod_short.js','mod_bonds.js','mod_fwd.js','mod_fx.js','mod_caps.js','mod_swpt.js','mod_credit.js','mod_notes.js','dui_a.js','dui_b.js','dui_c.js','dui_d.js','dui_e.js','dui_f.js','dui_g.js','dui_h.js','dui_us.js','dui_i.js','dui_j.js','dui_k.js','dui_l.js','dui_m.js','mod_conv.js','dui_n.js','dui_p.js','dui_q.js','dui_r.js','dui_s.js','dui_t.js','dui_u.js','dui_v.js','zz_boot.js']
app="(() => {\n'use strict';\n"+"\n".join(open(m).read() for m in mods)+"\n})();"
for bad in ('</script','<!--'):
    assert bad not in eng and bad not in app, bad
html=shell.replace('<!--SCRIPTS-->','<script id="rd-eng">\n'+eng+'\n</script>\n<script>\n'+app+'\n</script>')
open('index.html','w').write(html)
print(len(html)//1024,'KB')
