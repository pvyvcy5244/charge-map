# 高速のランプと一般道がつながる点（osm/touch.parquet）を取り出す。1_download.py の seg のあとに実行する
import sys,pyarrow as pa,pyarrow.compute as pc,pyarrow.parquet as pq
src=open(sys.argv[1]).read().split("if sys.argv[1]=='seg'")[0]
exec(src)
mw=pq.read_table('osm/mw.parquet',columns=['subclass','connectors'])
ids=pa.array(sorted({c['connector_id'] for r in mw.to_pylist() for c in r['connectors'] or []}))
CAR=pa.array(['trunk','primary','secondary','tertiary','residential','unclassified','living_street','service','unknown'])
def mask(a):
    m=pc.and_(box(a),pc.fill_null(pc.is_in(a['class'],CAR),False));c=pa.chunked_array(a['connectors']).combine_chunks()
    if isinstance(c,pa.ChunkedArray):c=c.chunk(0) if c.num_chunks else pa.array([],c.type)
    hit=pc.is_in(pc.struct_field(pc.list_flatten(c),'connector_id'),ids);rows=pc.unique(pc.filter(pc.list_parent_indices(c),hit))
    return pc.and_(m,pc.is_in(pa.array(range(len(c)),pa.int64()),rows.cast(pa.int64())))
run('theme=transportation/type=segment',['class','bbox','connectors'],['id','class','subclass','names','connectors','access_restrictions','geometry'],mask,'osm/touch.parquet',0)
