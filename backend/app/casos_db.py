"""Persistencia de casos e linha do tempo no SQLite."""
from __future__ import annotations
import sqlite3
from datetime import datetime
from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS tbl_caso (
 id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT UNIQUE, chv_ctr_ibge TEXT NOT NULL,
 contrato TEXT NOT NULL, titulo TEXT NOT NULL, descricao TEXT, status TEXT NOT NULL,
 prioridade TEXT NOT NULL, responsavel TEXT, area_escalada TEXT, prazo TEXT,
 proxima_acao TEXT, data_proxima_acao TEXT, aberto_em TEXT NOT NULL,
 atualizado_em TEXT NOT NULL, encerrado_em TEXT
);
CREATE INDEX IF NOT EXISTS ix_caso_chave ON tbl_caso(chv_ctr_ibge);
CREATE INDEX IF NOT EXISTS ix_caso_status ON tbl_caso(status);
CREATE TABLE IF NOT EXISTS tbl_caso_historico (
 id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER NOT NULL, registrado_em TEXT NOT NULL,
 autor TEXT, tipo TEXT NOT NULL, status_anterior TEXT, status_novo TEXT,
 comentario TEXT, area_escalada TEXT, responsavel TEXT, prazo TEXT,
 proxima_acao TEXT, data_proxima_acao TEXT, nome_cliente TEXT,
 FOREIGN KEY(caso_id) REFERENCES tbl_caso(id)
);
CREATE INDEX IF NOT EXISTS ix_caso_hist ON tbl_caso_historico(caso_id, id);
"""

def _con():
 config.DATA_DIR.mkdir(parents=True, exist_ok=True)
 con=sqlite3.connect(config.TRATATIVAS_DB); con.row_factory=sqlite3.Row
 con.execute('PRAGMA foreign_keys=ON'); con.executescript(SCHEMA)
 hist={r['name'] for r in con.execute('PRAGMA table_info(tbl_caso_historico)')}
 if 'nome_cliente' not in hist: con.execute('ALTER TABLE tbl_caso_historico ADD COLUMN nome_cliente TEXT')
 return con

def _row(r): return dict(r) if r else None

def abrir(d):
 agora=datetime.now().isoformat(timespec='seconds')
 with _con() as con:
  cur=con.execute("""INSERT INTO tbl_caso(chv_ctr_ibge,contrato,titulo,descricao,status,prioridade,responsavel,area_escalada,prazo,proxima_acao,data_proxima_acao,aberto_em,atualizado_em)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",(d['chave'],d['contrato'],d['titulo'],d.get('descricao'),'NOVO',d.get('prioridade','P2'),d.get('responsavel'),d.get('area_escalada'),d.get('prazo'),d.get('proxima_acao'),d.get('data_proxima_acao'),agora,agora))
  caso_id=cur.lastrowid; codigo=f"ACH-{datetime.now().year}-{caso_id:06d}"
  con.execute('UPDATE tbl_caso SET codigo=? WHERE id=?',(codigo,caso_id))
  con.execute("""INSERT INTO tbl_caso_historico(caso_id,registrado_em,autor,tipo,status_novo,comentario,area_escalada,responsavel,prazo,proxima_acao,data_proxima_acao)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)""",(caso_id,agora,d.get('autor'),'ABERTURA','NOVO',d.get('descricao'),d.get('area_escalada'),d.get('responsavel'),d.get('prazo'),d.get('proxima_acao'),d.get('data_proxima_acao')))
  return obter(caso_id,con)

def atualizar(caso_id,d):
 agora=datetime.now().isoformat(timespec='seconds')
 with _con() as con:
  atual=con.execute('SELECT * FROM tbl_caso WHERE id=?',(caso_id,)).fetchone()
  if not atual: return None
  novo=d.get('status') or atual['status']; encerrado=agora if novo in ('ENCERRADO','CANCELADO') else None
  campos={k:(d.get(k) if d.get(k) is not None else atual[k]) for k in ('prioridade','responsavel','area_escalada','prazo','proxima_acao','data_proxima_acao')}
  con.execute("""UPDATE tbl_caso SET status=?,prioridade=?,responsavel=?,area_escalada=?,prazo=?,proxima_acao=?,data_proxima_acao=?,atualizado_em=?,encerrado_em=? WHERE id=?""",
   (novo,campos['prioridade'],campos['responsavel'],campos['area_escalada'],campos['prazo'],campos['proxima_acao'],campos['data_proxima_acao'],agora,encerrado,caso_id))
  con.execute("""INSERT INTO tbl_caso_historico(caso_id,registrado_em,autor,tipo,status_anterior,status_novo,comentario,area_escalada,responsavel,prazo,proxima_acao,data_proxima_acao,nome_cliente)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",(caso_id,agora,d.get('autor'),'ATUALIZACAO',atual['status'],novo,d.get('comentario'),campos['area_escalada'],campos['responsavel'],campos['prazo'],campos['proxima_acao'],campos['data_proxima_acao'],d.get('nome_cliente')))
  return obter(caso_id,con)

def obter(caso_id,con=None):
 own=con is None; con=con or _con(); caso=_row(con.execute('SELECT * FROM tbl_caso WHERE id=?',(caso_id,)).fetchone())
 if caso:
  caso['historico']=[_row(r) for r in con.execute('SELECT * FROM tbl_caso_historico WHERE caso_id=? ORDER BY id DESC',(caso_id,))]
  caso['anexos']=[_row(r) for r in con.execute('SELECT * FROM tbl_caso_anexo WHERE caso_id=? ORDER BY id DESC',(caso_id,))] if 'tbl_caso_anexo' in {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")} else []
 if own: con.close()
 return caso

def listar(status=None,busca=None):
 with _con() as con:
  sql='SELECT * FROM tbl_caso WHERE 1=1'; p=[]
  if status: sql+=' AND status=?'; p.append(status)
  if busca: sql+=' AND (codigo LIKE ? OR contrato LIKE ? OR chv_ctr_ibge LIKE ? OR titulo LIKE ?)'; q=f'%{busca}%'; p += [q,q,q,q]
  sql+=' ORDER BY CASE WHEN status IN (\'ENCERRADO\',\'CANCELADO\') THEN 1 ELSE 0 END, atualizado_em DESC'
  return [_row(r) for r in con.execute(sql,p)]

# Migracao incremental: contato realizado e anexos do caso.
def garantir_campos_extras():
 with _con() as con:
  hist={r['name'] for r in con.execute('PRAGMA table_info(tbl_caso_historico)')}
  if 'nome_cliente' not in hist: con.execute('ALTER TABLE tbl_caso_historico ADD COLUMN nome_cliente TEXT')
  con.execute('''CREATE TABLE IF NOT EXISTS tbl_caso_anexo (
   id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER NOT NULL, nome_original TEXT NOT NULL,
   nome_arquivo TEXT NOT NULL, tipo TEXT, tamanho INTEGER, enviado_em TEXT NOT NULL,
   enviado_por TEXT, FOREIGN KEY(caso_id) REFERENCES tbl_caso(id))''')

def listar_anexos(caso_id):
 garantir_campos_extras()
 with _con() as con: return [_row(r) for r in con.execute('SELECT * FROM tbl_caso_anexo WHERE caso_id=? ORDER BY id DESC',(caso_id,))]

def registrar_anexo(caso_id,nome_original,nome_arquivo,tipo,tamanho,enviado_por=None):
 garantir_campos_extras(); agora=datetime.now().isoformat(timespec='seconds')
 with _con() as con:
  cur=con.execute('INSERT INTO tbl_caso_anexo(caso_id,nome_original,nome_arquivo,tipo,tamanho,enviado_em,enviado_por) VALUES(?,?,?,?,?,?,?)',(caso_id,nome_original,nome_arquivo,tipo,tamanho,agora,enviado_por))
  return _row(con.execute('SELECT * FROM tbl_caso_anexo WHERE id=?',(cur.lastrowid,)).fetchone())

def obter_anexo(anexo_id):
 garantir_campos_extras()
 with _con() as con: return _row(con.execute('SELECT * FROM tbl_caso_anexo WHERE id=?',(anexo_id,)).fetchone())
