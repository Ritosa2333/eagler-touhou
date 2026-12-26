from pathlib import Path
import ast,sys,gc,runpy,os,json
T=Path(__file__).resolve().parent;W=T.parent;D=W/'yachie-guard-b18-fresh-five-20261226';assert not D.exists(),'Do not overwrite an existing first-run batch'
p=T/'resume-yachie-guard-b18-20261226.py';tree=ast.parse(p.read_text(encoding='utf8'),filename=str(p));loop=next(n for n in tree.body if isinstance(n,ast.For) and isinstance(n.target,ast.Tuple) and [getattr(x,'id',None) for x in n.target.elts]==['index','row']);head=ast.Module(body=tree.body[:tree.body.index(loop)],type_ignores=[])
ns={'__file__':str(p),'__name__':'frozen_fresh_batch_initializer'};exec(compile(ast.fix_missing_locations(head),str(p),'exec'),ns);del ns,head,tree;gc.collect()
runpy.run_path(str(T/'continue-yachie-guard-b18-frozen-review-20261226.py'),run_name='__main__')
