# SA・PAと高速入口（highway.json）を Overture Maps（OpenStreetMap contributors, ODbL）から作る。手順は README を参照
import os,json,re,time,collections,sys
from concurrent.futures import ThreadPoolExecutor
import pyarrow as pa,pyarrow.fs as fs,pyarrow.parquet as pq,pyarrow.compute as pc
S=fs.S3FileSystem(anonymous=True,region='us-west-2')
B=(122.5,24,146.2,45.8);R='overturemaps-us-west-2/release/2026-12-16.0/'
def groups(P):
    F=[f for f in S.get_file_info(fs.FileSelector(R+P)) if f.size]
    def go(f):
        p=pq.ParquetFile(S.open_input_file(f.path));md=p.metadata;ix={md.schema.column(i).path:i for i in range(md.num_columns)};g=[]
        for i in range(md.num_row_groups):
            G=md.row_group(i);s={k:G.column(ix['bbox.'+k]).statistics for k in('xmin','xmax','ymin','ymax')}
            if s['xmin'].min<B[2] and s['xmax'].max>B[0] and s['ymin'].min<B[3] and s['ymax'].max>B[1]:g.append(i)
        return f.path,g
    with ThreadPoolExecutor(24) as e:return [(a,i) for a,g in e.map(go,F) for i in g]
def run(P,first,cols,mask,out,deadline):
    t=time.time();W=groups(P);print(P,len(W),'groups',round(time.time()-t),flush=True)
    def one(w):
        p=pq.ParquetFile(S.open_input_file(w[0]));a=p.read_row_group(w[1],columns=first)
        m=mask(a)
        if not pc.any(m).as_py():return None
        b=p.read_row_group(w[1],columns=cols);return b.filter(m)
    with ThreadPoolExecutor(12) as e:T=[x for x in e.map(one,W) if x is not None]
    T=pa.concat_tables(T,promote_options='default');pq.write_table(T,out);print(out,T.num_rows,round(time.time()-t),flush=True)
box=lambda a:pc.and_(pc.and_(pc.greater(pc.struct_field(a['bbox'],'xmin'),B[0]),pc.less(pc.struct_field(a['bbox'],'xmin'),B[2])),pc.and_(pc.greater(pc.struct_field(a['bbox'],'ymin'),B[1]),pc.less(pc.struct_field(a['bbox'],'ymin'),B[3])))
if sys.argv[1]=='seg':run('theme=transportation/type=segment',['class','bbox'],['id','class','subclass','names','routes','connectors','access_restrictions','destinations','road_flags','geometry'],lambda a:pc.and_(box(a),pc.fill_null(pc.equal(a['class'],'motorway'),False)),'osm/mw.parquet',0)
# 国道などの幹線道路（高速の終点が一般道につながるかの確認用）
elif sys.argv[1]=='roads':run('theme=transportation/type=segment',['class','bbox'],['class','geometry'],lambda a:pc.and_(box(a),pc.fill_null(pc.is_in(a['class'],pa.array(['trunk','primary'])),False)),'osm/roads.parquet',0)
# 駐車場（tools/build_parking.py 用）
elif sys.argv[1]=='park':run('theme=base/type=infrastructure',['class','bbox'],['class','source_tags','geometry'],lambda a:pc.and_(box(a),pc.fill_null(pc.equal(a['class'],'parking'),False)),'osm/park.parquet',0)
else:run('theme=base/type=infrastructure',['class','bbox','names'],['class','names','source_tags','geometry','bbox'],lambda a:pc.and_(box(a),pc.fill_null(pc.or_(pc.equal(a['class'],'motorway_junction'),pc.match_substring_regex(pc.fill_null(pc.struct_field(a['names'],'primary'),''),r'(サービスエリア|パーキングエリア|[SPＳＰ][AＡ]([ 　(（・]|$))')),False)),'osm/inf.parquet',0)
