# =====================================================================
# CÉLULA DE CARGA NO MYSQL — substitui o bloco "conection mysql" do notebook
# Grava primeiro em tbl_antichurn_nova, confere a quantidade e só depois
# troca pela oficial. Assim a Central e o Dashboard nunca ficam sem base.
# =====================================================================
from sqlalchemy import text

engine = utils.handle_conect_db('db_daily_fixa')

df_load = con.execute('from tbl_antichurn').df()

df_load.to_sql(
    name='tbl_antichurn_nova',
    con=engine,
    index=False,
    if_exists='replace',
    chunksize=100_000
)

with engine.begin() as c:
    qtd = c.execute(text('SELECT COUNT(*) FROM tbl_antichurn_nova')).scalar()
    if qtd != len(df_load):
        raise RuntimeError(f'Carga incompleta: {qtd} linhas no MySQL x {len(df_load)} no DuckDB. Oficial mantida.')

    existe = c.execute(text(
        "SELECT COUNT(*) FROM information_schema.TABLES "
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_antichurn'"
    )).scalar()

    c.execute(text('DROP TABLE IF EXISTS tbl_antichurn_anterior'))
    if existe:
        c.execute(text('RENAME TABLE tbl_antichurn TO tbl_antichurn_anterior, tbl_antichurn_nova TO tbl_antichurn'))
    else:
        c.execute(text('RENAME TABLE tbl_antichurn_nova TO tbl_antichurn'))
    c.execute(text('DROP TABLE IF EXISTS tbl_antichurn_anterior'))

engine.dispose()
print(f'tbl_antichurn publicada com {len(df_load):,} linhas.'.replace(',', '.'))
