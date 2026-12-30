// Planejamento Safra 26/27 - Sincronizacao App <-> Planilha (Google Sheets)
//
// Vincule este script a SUA planilha (a "verdade"):
//   Extensoes > Apps Script > selecione tudo, apague e cole este arquivo > Salvar
//   Implantar > Nova implantacao > Tipo: App da Web
//     Executar como: Voce | Quem tem acesso: Qualquer pessoa
//   Copie a URL (termina em /exec) e cole na tela "Sincronizar" do app.
//
// doGet  -> devolve os dados da planilha em JSON (mesmo formato do app).
// doPost -> grava de volta campos e insumos (add/remove/troca).

function ss(){ return SpreadsheetApp.getActiveSpreadsheet(); }
function sh(n){ return ss().getSheetByName(n); }
function S(v){ return v == null ? '' : String(v).trim(); }
// v498 (p): formato de número é cosmético. Aba convertida em "Tabela" no Sheets (colunas com tipo) recusa setNumberFormat
// com "Não é possível definir o formato de número das células em uma coluna com tipo" — isso derrubava a gravação inteira.
function fmt_(rg, f){ try { rg.setNumberFormat(f); } catch (e) {} }
function _erroEd_(out, ed, err){ if (!ed || ed.__i == null) return; out.erros = out.erros || []; if (out.erros.length < 60) out.erros.push({ i:ed.__i, msg:String(err) }); }
// TEXTO digitado por usuário → célula. Começando com = + - @ a planilha transformaria em FÓRMULA
// (ex.: uma observação "=IMPORTRANGE(...)" leria outras abas). O apóstrofo guarda como texto puro.
function T_(v){ v = S(v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
// regrava uma aba inteira SEM apagar antes: escreve as linhas novas e só depois limpa o que sobrou embaixo.
// (antes: clearContents + setValues — se o setValues falhasse no meio, a aba ficava VAZIA)
function regrava_(s, rows, ncol){
  var old = s.getLastRow(), oldc = s.getLastColumn();
  if (rows.length) s.getRange(1, 1, rows.length, ncol).setValues(rows);
  if (old > rows.length) s.getRange(rows.length + 1, 1, old - rows.length, Math.max(ncol, oldc || ncol)).clearContent();
  if (oldc > ncol && rows.length) s.getRange(1, ncol + 1, rows.length, oldc - ncol).clearContent();
}
// número tolerante a texto no padrão BR: "0,04" -> 0.04 ; "1.234,56" -> 1234.56
function N(v){
  if (typeof v === 'number') return isFinite(v) ? Math.round(v * 1e4) / 1e4 : 0;
  var s = String(v == null ? '' : v).trim(); if (!s) return 0;
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');   // vírgula = decimal; ponto = milhar
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');   // v429: "1.500" (só pontos de milhar) = 1500, não 1,5
  var n = parseFloat(s); return isFinite(n) ? Math.round(n * 1e4) / 1e4 : 0;
}

/* ----------------------------- LEITURA ----------------------------- */
// Os dados saem em DUAS partes, cada uma com seu cache (ver currentJson):
//  BASE = portfólio, talhões e planos (lê as ~20 abas de talhão), DRE, máquinas, preços, equipe (planilhas externas)
//         -> pesada; só muda quando alguém edita a planilha ou o app grava dose/estoque/preço etc.
//  APP  = compras, saídas, tarefas, execução, resultados, limites, NF-e... -> leve; muda a toda hora pelo app.
function readData(){
  var b = readBase_(), a = readAppPart_();
  for (var k in a) b[k] = a[k];
  return b;
}
var _BASE_MEMO_ = null;   // v431: base (portfólio, talhões) lida do cache ou UMA vez por execução — antes cada nota relia as ~20 abas duas vezes
function baseRapida_(){ if (_BASE_MEMO_) return _BASE_MEMO_; try { var sb = cacheGetK_('pb_'); if (sb){ _BASE_MEMO_ = JSON.parse(sb); return _BASE_MEMO_; } } catch (e) {} _BASE_MEMO_ = readBase_(); return _BASE_MEMO_; }
function readBase_(){
  var produtos = [], P = sh('PORTIFÓLIO');
  if (P){
    var pcol = pedidoColOf(P);                       // coluna "EM PEDIDO" (acha pelo cabeçalho; cria se não existir)
    var ccol = custoIniColOf(P);                     // coluna "CUSTO INICIAL" (R$/un do estoque inicial — v272)
    var nP = Math.max(1, Math.min(430, P.getMaxRows() - 3));   // linhas 4..433 — a MESMA faixa que a gravação usa
    var pv = P.getRange(4, 1, nP, 20).getValues();  // (antes só até a 415: produto novo nas linhas 416–433 não voltava ao app)
    var ped = P.getRange(4, pcol, nP, 1).getValues(), cini = P.getRange(4, ccol, nP, 1).getValues();
    for (var i = 0; i < pv.length; i++){
      var r = pv[i], prod = S(r[2]);            // C = produto
      if (!prod) continue;
      produtos.push({ empresa:S(r[0]), classe:S(r[1]), produto:prod, ativos:S(r[3]),
        un:S(r[5]), preco:N(r[18]), estoque:N(r[19]), pedido:N(ped[i][0]), custoIni:N(cini[i][0]) }); // S=preço(19), T=estoque(20), EM PEDIDO, CUSTO INICIAL
    }
  }

  var talhoes = [], A = sh('ÁREA PLANTIO');
  if (A){
    var ixEst = areaPlantioColEstoque_(A, false) - 1;   // v360: coluna ESTOQUE (FA/FE; vazio = automático pelo prefixo), achada pelo cabeçalho
    var av = A.getRange(2, 1, Math.max(1, A.getLastRow() - 1), Math.max(9, ixEst + 1)).getValues();
    for (var j = 0; j < av.length; j++){
      var t = av[j], id = S(t[0]), up = id.toUpperCase();
      if (up.indexOf('TL') !== 0 && up.indexOf('NV') !== 0) continue;   // TL* da planilha + NV* criados no app
      talhoes.push({ id:id, nome:S(t[1]), empreendimento:S(t[2]), produtividade:N(t[3]),
        area:N(t[4]), emp_safrinha:S(t[7]), prod_safrinha:N(t[8]), estoque:ixEst >= 0 ? _localNorm_(t[ixEst]) : '' });
    }
  }

  var planos = {}, semAba = [], abas = {};
  ss().getSheets().forEach(function(x){ abas[x.getName()] = x; });   // 1 chamada (antes: 1 busca por talhão)
  talhoes.forEach(function(t){
    var s = abas[t.id]; if (!s){ semAba.push(t.id); return; }
    var n = Math.max(10, s.getLastRow());                // só até a última linha usada (antes: a aba inteira, com as linhas vazias)
    var big = s.getRange(1, 1, n, 9).getValues();        // 0-based: linha L -> big[L-1]
    var m = talColMap(big[8]);                           // colunas detectadas pelo cabeçalho (linha 9)
    var split = findSafraSplit(big, n, m);               // linha do 2º cabeçalho = início da safrinha
    var pR1 = (split > 0) ? split - 1 : Math.min(224, n);
    var sR0 = (split > 0) ? split + 1 : 238;
    var psr = plantioSafRow(big, n, split);                               // MESMA regra da escrita (rótulo ou linha padrão)
    var plantioSaf = (psr > 0 && big[psr - 1]) ? dateISO(big[psr - 1][1]) : '';
    var cicloSaf = (split > 0) ? N(resumoVal(big, Math.max(5, split - 8), split - 1, 'CICLO')) : 0;
    planos[t.id] = { area:N(big[1][1]), empreendimento:S(big[2][1]), plantio:dateISO(big[3][1]), plantio_safrinha:plantioSaf,
      ciclo:N(resumoVal(big, 1, 8, 'CICLO')), ciclo_safrinha:cicloSaf,                       // ciclo da cultura (dias) -> colheita estimada
      principal: readOpsArr(big, 10, pR1, m), safrinha: readOpsArr(big, sR0, n, m) };
  });

  var precos = {}, D = sh('DRE ORÇADA');
  if (D){
    var dv = D.getRange(2, 1, 6, 15).getValues(); // linhas 2..7
    for (var c = 1; c < 15; c++){ var emp = S(dv[0][c]), pr = N(dv[5][c]); if (emp && pr) precos[emp] = pr; }
  }

  var maquinas = [], C = sh('CUSTO OPERAÇÃO');
  if (C){
    var cv = C.getRange(2, 1, 40, 13).getValues();
    for (var k = 0; k < cv.length; k++){
      var m = cv[k], conj = S(m[3]);
      if (!conj || conj === '+' || typeof m[4] !== 'number') continue;
      maquinas.push({ conjunto:conj, maquina:S(m[1]), implemento:S(m[2]), largura:N(m[4]),
        velocidade:N(m[5]), eficiencia:N(m[6]), ha_h:N(m[7]), l_h:N(m[8]), hm_ha:N(m[9]),
        l_ha:N(m[10]), custo_hm_ha:N(m[11]), rs_hm:N(m[12]) });
    }
  }

  return { safra:'2026/2027', produtos:produtos, talhoes:talhoes, planos:planos, abas_faltando:semAba,
    precos_cultura:precos, maquinas:maquinas };   // precos_app e equipe_sst: chaves próprias do cache (6 h), fora da leitura fria da base
}
// Parte APP do pacote: UMA chave por aba. Cada chave tem o seu próprio cache (ver currentJson): uma gravação só
// invalida as chaves que ela mexe (APP_INVALIDA_), e o próximo puxar relê só essas abas — não as 17.
var APP_TODAS_ = ['ativ_app','bens_app','safras_app','retornos','recom_app','movimentacao','tarefas_app','realizado_app','result_app','opplan_app','limites_app','experimentos_app','afericoes_app','stand_app',
  'ocorrencias_app','monit_app','produtividade_app','bulas_app','misturas_app','compras_app','depara_nfe','nfe_resumo','nfe_estados','precos_app','equipe_sst','config_app','chuva_est','financeiro','manutencao','vendas','pesagem','maquinas_app','abast_app','os_app','conjuntos_app','checklist_app','catalogo_extra','transferencias_app','movimentos_app','contagens_app'];   // v361: transferências entre fazendas · v362: contagens físicas   // v295: módulo Máquinas · v340: checklist pré-uso · v351: catálogo extra (bulas lidas pela IA)
var APP_TTL_ = { precos_app:21600, equipe_sst:21600, config_app:21600, chuva_est:3600, pesagem:600, nfe_resumo:900, nfe_estados:900, financeiro:900 };   // v431: NF-e e financeiro 15 min (abas também mexidas por gatilho/à mão)   // pesagem: planilha da balança (Pesagem v2), 10 min   // chuva_est: planilha do Monitor de Irrigação, 1 h   // config_app: aba CONFIG APP (Copernicus etc.), 6 h   // planilhas EXTERNAS (banco de preços, SST): 6 h — __precos limpa tudo na hora
var APP_LER_ = { retornos:function(){ return readRetornos(); }, movimentacao:function(){ return readMovimentacao(); }, tarefas_app:function(){ return readTarefasApp(); },
  realizado_app:function(){ return readRealizadoApp(); }, result_app:function(){ return readMapApp('RESULTADO APP'); }, opplan_app:function(){ return readMapApp('PLANO OPS APP'); },
  limites_app:function(){ return readMapApp('LIMITES APP'); }, experimentos_app:function(){ return readMapApp('EXPERIMENTOS APP'); },   // v278: áreas de referência dentro do talhão
  // v336: estas duas linhas estavam DENTRO do comentário acima desde a v278 — a planilha devolvia afericoes_app e stand_app
  // nulos, o app achava que as abas não existiam e não enviava nem puxava contagens de stand e aferições
  afericoes_app:function(){ return readMapApp(AFER_SHEET); }, stand_app:function(){ return readMapApp(STAND_SHEET); },
  ocorrencias_app:function(){ return readMapApp(OCOR_SHEET); }, monit_app:function(){ return readMapApp(MONIT_SHEET); }, produtividade_app:function(){ return readMapApp(PROD_SHEET); }, bulas_app:function(){ return readMapApp(BULAS_SHEET); },   // v328: monitoramento (pragas/doenças/daninhas com GPS)
  checklist_app:function(){ return readMapApp(CHECK_SHEET); },   // v340: checklist pré-uso do operador
  catalogo_extra:function(){ return readMapApp(CATEXTRA_SHEET); },   // v351: produtos lidos da bula pela IA (faltam nos dados abertos do MAPA)
  misturas_app:function(){ return readMapApp(MIST_SHEET); }, compras_app:function(){ return readMapApp('COMPRAS APP'); }, depara_nfe:function(){ return readDeParaNfe(); },
  nfe_resumo:function(){ return nfeResumo_(); }, nfe_estados:function(){ return nfeEstados_(); },
  precos_app:function(){ return readPrecosSheet(); }, equipe_sst:function(){ return readEquipeSST(); }, config_app:function(){ return readConfigApp(); },
  chuva_est:function(){ return readChuvaEstacao(); }, financeiro:function(){ return readFinanceiro(); }, manutencao:function(){ return readManutencao(); }, vendas:function(){ return readVendas(); }, pesagem:function(){ return readPesagem(); },
  maquinas_app:function(){ return readMapApp(MAQ_APP_SHEET); }, abast_app:function(){ return readMapApp(ABAST_SHEET); }, os_app:function(){ return readMapApp(OS_SHEET); },   // v295
  transferencias_app:function(){ return readMapApp(TRANSF_SHEET); },   // v361
  safras_app:function(){ return readMapApp(SAFRA_FECHO_SHEET); },   // v418
  bens_app:function(){ return readMapApp(BENS_SHEET); },   // v426
  ativ_app:function(){ return readMapApp(ATIV_SHEET); },   // v438
  movimentos_app:function(){ return readMapApp(MOVAV_SHEET); },   // v384
  recom_app:function(){ return readMapApp(RECOM_APP_SHEET); },   // v401: recomendações compartilhadas
  contagens_app:function(){ return readMapApp(CONTAGEM_SHEET); },   // v362
  conjuntos_app:function(){ return readMapApp(CONJ_SHEET); } };   // v302: conjuntos montados, edições e conjunto por operação
var MAQ_APP_SHEET = 'MÁQUINAS APP', ABAST_SHEET = 'ABASTECIMENTOS APP', OS_SHEET = 'OS MÁQUINAS APP';   // v295: módulo Máquinas (KEY|JSON como os experimentos)
var BENS_SHEET = 'BENS APP';
var ATIV_SHEET = 'ATIVIDADES APP';   // v438: safras (ano, início, fim), atividades (Soja, Laranja, Bovinos…) e safra de origem das vendas — KEY|JSON   // v426: bens do patrimônio (terra, benfeitorias, grãos armazenados, veículos, dívidas fora do Financeiro) — KEY|JSON
var SAFRA_FECHO_SHEET = 'FECHAMENTOS SAFRA';   // v418: foto dos números de cada safra (KEY|JSON) para o comparativo entre safras
var TRANSF_SHEET = 'TRANSFERÊNCIAS APP';   // v361: transferências de estoque entre fazendas (KEY|JSON); cada uma vira 2 linhas no razão
var MOVAV_SHEET = 'MOVIMENTOS APP';   // v384: movimentos avulsos (empréstimo, devolução, venda a terceiro, compra sem nota); cada um vira 1 linha no razão
var RECOM_APP_SHEET = 'RECOMENDAÇÕES APP';   // v401: recomendações de aplicação compartilhadas entre aparelhos (KEY|JSON, merge por _u; apagadas ficam como del)
var CONTAGEM_SHEET = 'CONTAGENS APP';   // v362: contagens físicas (KEY|JSON); contagem fechada vira ajustes (ENTRADA/SAÍDA) no razão
var CONJ_SHEET = 'CONJUNTOS APP';   // v302: conjuntos (máquina + implemento) montados no app, edições dos da CUSTO OPERAÇÃO e conjunto escolhido por operação
function readAppKeys_(keys){
  _LER_MEMO_ = {}; var out = {};
  try {
    if ((keys.indexOf('nfe_resumo') >= 0 || keys.indexOf('nfe_estados') >= 0) && sh(NFE_IDX_SHEET)) _CTR_MEMO_ = nfeContratos_();   // contratos: calcula 1x só (resumo e estados usam)
    keys.forEach(function(k){ out[k] = APP_LER_[k] ? APP_LER_[k]() : null; });
    return out;
  } finally { _CTR_MEMO_ = null; _LER_MEMO_ = null; }
}
function readAppPart_(){ return readAppKeys_(APP_TODAS_); }
// ---- Equipe puxada do sistema de RH / SST (planilha SEPARADA) ----
// Cole o ID **ou** a URL da planilha de RH (a "SST_GoogleSheets_BancoDeDados").
// O ID é a parte entre /d/ e /edit — ex.: https://docs.google.com/spreadsheets/d/AQUI_O_ID/edit
// (pode colar a URL inteira que o código extrai o ID). NÃO é a URL do Web App (/exec).
// Deixe '' para procurar uma aba SST/EQUIPE dentro da própria planilha de planejamento.
var SST_DB_ID = '1y-lZPzzJkj-F2at99XrEpCeUJ2MYjA1Ddf3sgzeYXGw';
// extrai o ID de uma URL de planilha; ignora URLs de Web App (/exec) e outras
function _sstId(){
  var v = ''; try { v = S(configAppMapa_()['PLANILHA SST']); } catch (e) {}   // v311: CONFIG APP → PLANILHA SST (link ou id) vem antes do valor no código
  if (!v) v = String(SST_DB_ID||'').trim(); if (!v) return '';
  var m = v.match(/\/d\/([a-zA-Z0-9_-]{20,})/); if (m) return m[1];   // URL de planilha
  if (/^https?:/i.test(v)) return '';                                 // qualquer outra URL: inválida aqui
  return v;                                                           // já é o ID puro
}
function sstSS(){
  var id = _sstId();
  if (id){ try { return SpreadsheetApp.openById(id); } catch(e){ return null; } }  // ID externo: não cai na planilha local
  return ss();                                                        // sem ID: procura aba na própria planilha
}
// abas internas do app que NUNCA são equipe (evita ler "EQUIPE APP", "TAREFAS APP"...)
function _isAppTab(nm){ nm = String(nm||'').toUpperCase(); return / APP$/.test(nm) || nm.indexOf('MOVIMENTA')>=0 || nm.indexOf(' APP ')>=0; }
// Detecta a aba (FUNCIONARIOS / BancoDeDados / SST / EQUIPE / RH...) e as colunas
// (nome, função, setor/unidade, status) pelo cabeçalho. Retorna só quem está ATIVO.
// ---- CONFIG APP: aba opcional de chave | valor (coluna A = chave, B = valor), igual à do Monitor de Irrigação.
// PLANILHA IRRIGACAO: link (ou id) da planilha do Monitor de Irrigação — traz a chuva diária da estação (aba CLIMA + CLIMA INMET).
// Copernicus (NDVI Sentinel-2): COPERNICUS INSTANCE ID e os nomes das camadas; PASTA CONTORNOS (opcional): id da pasta
// do Drive com os KML/KMZ/Shapefile dos talhões (sem ela, usa/cria a pasta "Contornos" ao lado da planilha). O app usa o ID da planilha
// quando não tem um ID colado no aparelho — assim todos os celulares ganham o NDVI sem configurar um por um.
var CONFIG_APP_SHEET = 'CONFIG APP';
function configAppMapa_(){   // CONFIG APP crua: { 'CHAVE': 'valor' } (chave em maiúsculas, espaços simples)
  if (_LER_MEMO_ && _LER_MEMO_.__cfgApp) return _LER_MEMO_.__cfgApp;   // v431: uma leitura por montagem do pacote
  var s = ss().getSheetByName(CONFIG_APP_SHEET); var m = {};
  if (s && s.getLastRow() >= 1){ s.getRange(1, 1, s.getLastRow(), 2).getValues().forEach(function(l){ var k = S(l[0]).toUpperCase().replace(/\s+/g,' ').trim(); if (k) m[k] = S(l[1]).trim(); }); }
  if (_LER_MEMO_) _LER_MEMO_.__cfgApp = m;
  return m;
}
// v441: SIM na CONFIG APP → o app esconde os botões e a planilha recusa __titulo/__baixa/__concilia/__fechamento/__finArquivo/__bancoIa
// (títulos que nascem da classificação das notas continuam entrando). Liga/desliga em Cadastros (admin) via __cadFin tipo 'financeiro'.
function finBloqueado_(){ try { return /^(sim|s|true|1|x)$/i.test(S(configAppMapa_()['FINANCEIRO BLOQUEADO'])); } catch (e) { return false; } }
function readConfigApp(){
  var m = configAppMapa_();
  var lim = function(x){ return S(x).replace(/[^A-Za-z0-9_-]/g, ''); };   // tira aspas, tab, espaço (a célula pode vir com "\t…")
  return { copernicus: { instancia: lim(m['COPERNICUS INSTANCE ID']), camadas: { ndvi: lim(m['COPERNICUS CAMADA NDVI']) || 'VEGETATION_INDEX', ndmi: lim(m['COPERNICUS CAMADA NDMI']) || 'MOISTURE_INDEX',
    cir: lim(m['COPERNICUS CAMADA INFRAVERMELHO']) || 'COLOR_INFRARED', cor: lim(m['COPERNICUS CAMADA COR NATURAL']) || 'TRUE_COLOR' } },
    maquinas: { whats: S(m['WHATSAPP MAQUINAS']).replace(/\D/g, '') },   // v299: QR do WhatsApp nas etiquetas
    financeiro: { bloqueado: finBloqueado_() } };   // v441: lançamentos do Financeiro bloqueados (CONFIG APP → FINANCEIRO BLOQUEADO = SIM)
}
// ---- Chuva da estação meteorológica (planilha do app Monitor de Irrigação) ----
// CONFIG APP → PLANILHA IRRIGACAO = link da planilha. Lê a aba CLIMA (1 linha por dia e fazenda: chuva da estação Ecowitt,
// ou estimada pelo Open-Meteo quando a fazenda não tem estação — coluna "Estimado" diz) e a CLIMA INMET (estação do INMET,
// usada para os dias em que a estação da fazenda falhou). Só leitura; a planilha da irrigação não é alterada.
function _idPlanilha_(v){ v = S(v); if (!v) return ''; var m = v.match(/\/d\/([a-zA-Z0-9_-]{20,})/); if (m) return m[1]; if (/^https?:/i.test(v)) return ''; return v.replace(/[^a-zA-Z0-9_-]/g, ''); }
// grava (ou atualiza) uma linha chave | valor | obs na CONFIG APP
function configAppGravar_(chave, valor, obs){
  var t = sheetCols_(CFGAPP_SHEET, ['CHAVE','VALOR','OBS']), s = t.s, L = 0;
  if (s.getLastRow() >= 2) s.getRange(2, 1, s.getLastRow() - 1, 1).getValues().forEach(function(r, i){ if (!L && _hkey(r[0]) === _hkey(chave)) L = 2 + i; });
  if (!L) L = _novaLinha_(s);
  s.getRange(L, 1, 1, 3).setValues([[chave, valor, obs || '']]);
  try { CacheService.getScriptCache().remove('pa_config_app_'); } catch (e) {}
  try { cacheClearAppKeys_(['config_app']); } catch (e) {}   // v308: o pacote config_app (6 h) voltava com o valor antigo
}
// sem link na CONFIG APP: procura sozinho, entre as planilhas mexidas nos últimos 15 dias, a do Monitor de Irrigação
// (tem as abas CLIMA, FAZENDAS e LEITURAS) e grava o link na CONFIG APP. Tenta no máximo 1 vez a cada 6 h.
function localizarPlanilhaIrrigacao_(){
  var c = CacheService.getScriptCache(); if (c.get('irrig_busca')) return ''; c.put('irrig_busca', '1', 21600);
  var desde = Utilities.formatDate(new Date(Date.now() - 15 * 86400000), 'UTC', 'yyyy-MM-dd'), meu = ss().getId(), n = 0;
  var it = DriveApp.searchFiles("mimeType = 'application/vnd.google-apps.spreadsheet' and modifiedDate > '" + desde + "' and trashed = false");
  while (it.hasNext() && n < 60){ var f = it.next(); n++; if (f.getId() === meu) continue;
    try { var b = SpreadsheetApp.openById(f.getId());
      if (b.getSheetByName('CLIMA') && b.getSheetByName('FAZENDAS') && b.getSheetByName('LEITURAS')){
        configAppGravar_('PLANILHA IRRIGACAO', f.getUrl(), 'Planilha do Monitor de Irrigação (achada automaticamente): chuva da estação para o app. Troque o link se for outra.');
        return f.getId(); } } catch (e) {}
  }
  return '';
}
function readChuvaEstacao(){
  var cfg = configAppMapa_(), id = _idPlanilha_(cfg['PLANILHA IRRIGACAO'] || cfg['PLANILHA IRRIGAÇÃO'] || cfg['PLANILHA IRRIGACAO (LINK)']);
  if (!id) id = localizarPlanilhaIrrigacao_();
  if (!id) return null;
  var b; try { b = SpreadsheetApp.openById(id); } catch (e) { return { erro:'não consegui abrir a planilha da irrigação — confira o link em CONFIG APP → PLANILHA IRRIGACAO' }; }
  var tz = Session.getScriptTimeZone() || 'America/Sao_Paulo', out = { em:Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ss"), nome:b.getName(), dias:[], inmet:[] };
  var iso = function(v){ if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd'); var t = S(v), m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ''; };
  var num = function(v){ var t = S(v).replace(',', '.'); if (t === '') return null; var n = Number(t); return isFinite(n) ? n : null; };
  var cl = b.getSheetByName('CLIMA');
  if (cl && cl.getLastRow() >= 2){
    var cab = cl.getRange(1, 1, 1, cl.getLastColumn()).getValues()[0].map(S), col = function(h){ return cab.indexOf(h); };
    var cD = col('Data'), cC = col('Chuva (mm)'), cE = col('Estimado'), cF = col('Fazenda'), cTx = col('Tmax'), cTn = col('Tmin'), cN = col('Leituras (eq. 10 min)');
    if (cD >= 0 && cC >= 0) cl.getRange(2, 1, cl.getLastRow() - 1, cab.length).getValues().forEach(function(l){
      var d = iso(l[cD]); if (!d) return; var mm = num(l[cC]); if (mm == null) return;
      out.dias.push({ d:d, f:cF >= 0 ? S(l[cF]) : '', mm:Math.round(mm * 10) / 10, est:(cE >= 0 && /chuva/i.test(S(l[cE]))) ? 1 : 0,
        n:cN >= 0 ? num(l[cN]) : null, tx:cTx >= 0 ? num(l[cTx]) : null, tn:cTn >= 0 ? num(l[cTn]) : null }); });
  }
  var im = b.getSheetByName('CLIMA INMET');
  if (im && im.getLastRow() >= 2){
    var cab2 = im.getRange(1, 1, 1, im.getLastColumn()).getValues()[0].map(S), c2 = function(h){ return cab2.indexOf(h); };
    var dD = c2('Data'), dC = c2('Chuva (mm)'), dF = c2('Fazenda'), dH = c2('Horas medidas'), dE = c2('Estação');
    if (dD >= 0 && dC >= 0) im.getRange(2, 1, im.getLastRow() - 1, cab2.length).getValues().forEach(function(l){
      var d = iso(l[dD]); if (!d) return; var mm = num(l[dC]); if (mm == null) return;
      out.inmet.push({ d:d, f:dF >= 0 ? S(l[dF]) : '', mm:Math.round(mm * 10) / 10, h:dH >= 0 ? num(l[dH]) : null, e:dE >= 0 ? S(l[dE]) : '' }); });
  }
  var fz = {}; out.dias.forEach(function(x){ fz[x.f] = 1; }); out.fazendas = Object.keys(fz);
  if (!out.dias.length) out.aviso = 'a planilha da irrigação ainda não tem a aba CLIMA preenchida (rode Calcular no Monitor de Irrigação)';
  return out;
}
function readEquipeSST(){
  var b = sstSS(); if (!b) return [];               // ID configurado mas ilegível
  var all = b.getSheets();
  var pref = ['FUNCIONARIOS','FUNCIONÁRIOS','BANCODEDADOS','BANCO DE DADOS','SST','EQUIPE SST','EQUIPE','01_RH_MESTRE','RH_MESTRE','COLABORADORES','PESSOAL'];
  var ordered = [];
  for (var p=0;p<pref.length;p++){ for (var i=0;i<all.length;i++){ var nm=all[i].getName().toUpperCase().trim();
    if (_isAppTab(nm)) continue;
    if (nm===pref[p] || (pref[p].length>=4 && nm.indexOf(pref[p])>=0)) { if (ordered.indexOf(all[i])<0) ordered.push(all[i]); } } }
  for (var j=0;j<all.length;j++){ if (!_isAppTab(all[j].getName()) && ordered.indexOf(all[j])<0) ordered.push(all[j]); }
  for (var s=0;s<ordered.length;s++){
    var got = _parseEquipeSheet(ordered[s]);
    if (got && got.length) return got;   // primeira aba que tem gente vence
  }
  return [];
}
function _parseEquipeSheet(sh){
  if (!sh) return []; var last = Math.min(sh.getLastRow(), 600); if (last < 1) return [];   // equipe: 600 linhas bastam (aba gigante da SST não trava o puxar)
  var lastCol = Math.max(2, Math.min(30, sh.getLastColumn()));
  var grid = sh.getRange(1, 1, last, lastCol).getValues();
  var hdrRow=-1, cFull=-1, cShort=-1, cFunc=-1, cSetor=-1, cUnid=-1, cStatus=-1, cId=-1;
  for (var h=0; h<Math.min(grid.length, 10); h++){
    var row = grid[h]; var full=-1, sht=-1, fun=-1, set=-1, uni=-1, sta=-1, idc=-1;
    for (var c=0;c<row.length;c++){
      var t = S(row[c]).toUpperCase().replace(/_/g,' ');
      if (full<0 && t.indexOf('NOME COMPLETO')>=0) full=c;
      if (sht<0 && (t==='NOME CURTO' || t==='NOME'|| t.indexOf('NOME CURTO')>=0)) sht=c;
      if (full<0 && sht<0 && (t.indexOf('FUNCIONÁRIO')>=0 || t.indexOf('FUNCIONARIO')>=0 || t.indexOf('COLABORADOR')>=0)) full=c;
      if (fun<0 && (t==='FUNCAO' || t==='FUNÇÃO' || t.indexOf('FUNCAO')>=0 || t.indexOf('FUNÇÃO')>=0 || t==='CARGO' || t.indexOf('CARGO')>=0)) fun=c;
      if (set<0 && (t==='SETOR' || t.indexOf('SETOR')>=0)) set=c;
      if (uni<0 && (t==='UNIDADE' || t.indexOf('UNIDADE')>=0 || t.indexOf('FAZENDA')>=0)) uni=c;
      if (sta<0 && (t==='STATUS' || t.indexOf('STATUS')>=0 || t==='SITUACAO' || t.indexOf('SITUAÇÃO')>=0)) sta=c;
      if (idc<0 && (t==='ID' || t==='ID FUNC' || t.indexOf('ID FUNC')>=0 || t==='MATRICULA' || t.indexOf('MATRÍCULA')>=0)) idc=c;
    }
    if (full>=0 || sht>=0){ hdrRow=h; cFull=full; cShort=sht; cFunc=fun; cSetor=set; cUnid=uni; cStatus=sta; cId=idc; break; }
  }
  var cSet = cSetor>=0 ? cSetor : cUnid;               // sem SETOR? usa UNIDADE (fazenda)
  var out=[], seen={};
  if (hdrRow < 0){
    // sem cabeçalho reconhecido: col A = nome, col B = função
    for (var r0=0; r0<grid.length; r0++){
      var nm0=S(grid[r0][0]); if(!nm0) continue; var up0=nm0.toUpperCase();
      if (up0==='NOME'||up0.indexOf('FUNCION')>=0||up0.indexOf('COLABORADOR')>=0) continue;
      var k0=up0; if(seen[k0]) continue; seen[k0]=1;
      out.push({ id:'sst:'+nm0, nome:nm0, funcao:(lastCol>=2?S(grid[r0][1]):''), setor:'', sst:true });
    }
    return out;
  }
  for (var r=hdrRow+1; r<grid.length; r++){
    var full = cFull>=0 ? S(grid[r][cFull]) : '';
    var sh1  = cShort>=0 ? S(grid[r][cShort]) : '';
    var nome = full || sh1; if (!nome) continue;
    var status = cStatus>=0 ? S(grid[r][cStatus]).toUpperCase() : '';
    if (status && (status.indexOf('DESLIG')>=0 || status.indexOf('DEMIT')>=0 || status.indexOf('EX-')>=0 || status.indexOf('EX ')>=0 || status.indexOf('INATIV')>=0 || status.indexOf('AFAST')>=0)) continue; // fora: só time ativo
    var idf = cId>=0 ? S(grid[r][cId]) : '';
    var display = sh1 || full;                          // nome curto é melhor no quadro
    var key = (idf||display).toUpperCase(); if (seen[key]) continue; seen[key]=1;
    out.push({ id:'sst:'+(idf||display), nome:display, nomeCompleto:full||display,
      funcao: cFunc>=0 ? S(grid[r][cFunc]) : '', setor: cSet>=0 ? S(grid[r][cSet]) : '', sst:true });
  }
  return out;
}
// ---- Execução das operações de campo (OV.realizado): sincroniza status entre aparelhos ----
var REALIZADO_SHEET_APP = 'REALIZADO APP';
function readRealizadoApp(){
  var b = ss(), s = b.getSheetByName(REALIZADO_SHEET_APP), out = {};
  if (!s) return out; var last = s.getLastRow(); if (last < 2) return out;
  var v = s.getRange(2,1,last-1,2).getValues();
  for (var i=0;i<v.length;i++){ var k=S(v[i][0]); if(!k) continue; try { out[k]=JSON.parse(v[i][1]); } catch(e){} }
  return out;
}
function writeRealizadoApp(map){
  var inc = writeMapIncr_(REALIZADO_SHEET_APP, map); if (inc) return inc;   // incremental (só as linhas que mudaram)
  map = map || {}; var b = ss(), s = b.getSheetByName(REALIZADO_SHEET_APP) || b.insertSheet(REALIZADO_SHEET_APP);
  var cur = readRealizadoApp();                       // merge por chave: mantém o mais recente (_u)
  for (var k in map){ var inc = map[k]; if(!inc || typeof inc!=='object') continue;
    var iu = +inc._u||0, lu = (cur[k] && +cur[k]._u)||0; if(!cur[k] || iu>=lu) cur[k]=inc; }
  var rows = [['KEY','JSON','ATUALIZADO']];
  for (var kk in cur){ rows.push([kk, JSON.stringify(cur[kk]), (cur[kk] && cur[kk]._u)||'']); }
  _keyTexto_(s, rows.length); regrava_(s, rows, 3); try { s.setFrozenRows(1); } catch(e){}
  return { rows: rows.length-1 };
}
// mapa genérico chave->JSON (merge por chave pelo _u) numa aba KEY|JSON|ATUALIZADO — usado por Resultados
// KEY lida como TEXTO: uma chave de NF-e (44 dígitos) gravada sem formato de texto vira número (3.1e+43) e
// perde os dígitos — nesse caso vale o id de dentro do JSON. A coluna passa a ser formatada como texto ao gravar.
function readMapApp(name){
  var b = ss(), s = b.getSheetByName(name), out = {};
  if (!s) return out; var last = s.getLastRow(); if (last < 2) return out;
  var v = s.getRange(2,1,last-1,2).getValues();
  for (var i=0;i<v.length;i++){ var k=S(v[i][0]); if(!k) continue;
    try { var o=JSON.parse(v[i][1]); if (o && typeof o.id === 'string' && o.id && (typeof v[i][0] !== 'string' || k !== o.id)) k = o.id; out[k]=o; } catch(e){} }
  return out;
}
function _keyTexto_(s, n){ try { fmt_(s.getRange(1, 1, Math.max(n, 2), 1), '@'); } catch (e) {} }
// GRAVAÇÃO INCREMENTAL: lê só KEY e ATUALIZADO, grava só as linhas que mudaram (linha existente → setValues nela;
// chave nova → linhas novas no fim). Antes, cada envio relia e regravava a aba inteira (minutos com milhares de linhas).
// Devolve null quando é melhor o caminho completo: aba nova/cabeçalho diferente, KEY virada número (conserto) ou
// muitas mudanças. Registro com JSON acima de 49 mil letras é recusado com aviso (o limite da célula é 50 mil).
var _MAP_ERROS_ = [];
function writeMapIncr_(name, map, cab, linhaFn){
  map = map || {}; var b = ss(), s = b.getSheetByName(name); if (!s) return null;
  var head = ['KEY','JSON','ATUALIZADO'].concat(cab || []), ncol = head.length, last = s.getLastRow(), lastCol = s.getLastColumn();
  if (last < 1 || lastCol < ncol) return null;
  var h = s.getRange(1, 1, 1, ncol).getValues()[0]; for (var i = 0; i < ncol; i++) if (S(h[i]) !== head[i]) return null;
  var keys = last >= 2 ? s.getRange(2, 1, last - 1, 1).getValues() : [], upd = last >= 2 ? s.getRange(2, 3, last - 1, 1).getValues() : [];
  var rowOf = {}; for (var r = 0; r < keys.length; r++){ var k = keys[r][0]; if (k === '' || k == null) continue; if (typeof k !== 'string') return null; rowOf[k] = r + 2; }
  var muda = [];
  for (var kk in map){ var inc = map[kk]; if (!inc || typeof inc !== 'object') continue;
    var js = JSON.stringify(inc); if (js.length > 49000){ _MAP_ERROS_.push(name + ': registro ' + kk + ' grande demais (' + js.length + ' letras) — não foi gravado'); continue; }
    var rw = rowOf[kk], iu = +inc._u || 0, lu = rw ? N(upd[rw - 2][0]) : 0;
    if (rw && iu < lu) continue;                                              // a planilha tem versão mais nova
    muda.push({ k:kk, r:rw, inc:inc, js:js }); }
  if (muda.length > 80) return null;
  var linha = function(m){ return [m.k, m.js, m.inc._u || ''].concat(cab ? linhaFn(m.inc) : []); };
  var novos = [];
  muda.forEach(function(m){ if (m.r) s.getRange(m.r, 1, 1, ncol).setValues([linha(m)]); else novos.push(m); });
  if (novos.length){ var r0 = _novaLinha_(s); fmt_(s.getRange(r0, 1, novos.length, 1), '@'); s.getRange(r0, 1, novos.length, ncol).setValues(novos.map(linha)); }
  return { rows: keys.length + novos.length, mudou: muda.length };
}
// v501 (r): aba convertida em "Tabela" no Sheets (colunas com tipo: Data, Número…) recusa setValues de texto na coluna tipada com
// "Não é possível definir o formato de número das células em uma coluna com tipo". O script não desfaz a Tabela; a mensagem
// diz QUAL aba é e o que fazer (botão direito na tabela → "Converter em intervalo").
function _tabelaErro_(name, e){ var m = String(e && e.message || e);
  if (/coluna com tipo|typed column|column with (a )?type/i.test(m)) return 'a aba "' + name + '" foi convertida em Tabela no Sheets e recusa a gravação — abra a aba, clique com o botão direito na tabela e escolha "Converter em intervalo"; depois toque em Enviar agora';
  return e; }
function writeMapApp(name, map){ try { return _writeMapApp0_(name, map); } catch (e) { throw _tabelaErro_(name, e); } }
function writeMapAppLeg_(name, map, cab, linhaFn){ try { return _writeMapAppLeg0_(name, map, cab, linhaFn); } catch (e) { throw _tabelaErro_(name, e); } }
function _writeMapApp0_(name, map){
  var inc = writeMapIncr_(name, map); if (inc) return inc;
  map = map || {}; var b = ss(), s = b.getSheetByName(name) || b.insertSheet(name);
  // v431: lê cru para não perder linha com JSON ilegível (readMapApp pulava e a regravação apagava)
  var last = s.getLastRow(), raw = last >= 2 ? s.getRange(2, 1, last - 1, 3).getValues() : [], cur = {}, ileg = [];
  raw.forEach(function(v){ var k = S(v[0]); if (!k) return; try { var o = JSON.parse(v[1]); if (o && typeof o.id === 'string' && o.id && (typeof v[0] !== 'string' || k !== o.id)) k = o.id; cur[k] = o; } catch (e) { ileg.push([v[0], v[1], v[2]]); } });
  for (var k in map){ var inc = map[k]; if(!inc || typeof inc!=='object') continue;
    var js0 = JSON.stringify(inc); if (js0.length > 49000){ _MAP_ERROS_.push(name + ': registro ' + k + ' grande demais (' + js0.length + ' letras) — não foi gravado'); continue; }   // v431: mesmo limite do caminho incremental
    var iu = +inc._u||0, lu = (cur[k] && +cur[k]._u)||0; if(!cur[k] || iu>=lu) cur[k]=inc; }
  var rows = [['KEY','JSON','ATUALIZADO']], corte = Date.now() - 120 * 86400000;
  for (var kk in cur){ var o2 = cur[kk]; if (o2 && o2.del){ var u2 = o2._u, ms2 = typeof u2 === 'number' ? u2 : Date.parse(String(u2 || '')); if (isFinite(ms2) && ms2 < corte) continue; }   // v431: apagado há mais de 120 dias sai da aba
    rows.push([kk, JSON.stringify(o2), (o2 && o2._u)||'']); }
  ileg.forEach(function(r){ rows.push(r); });
  _keyTexto_(s, rows.length); regrava_(s, rows, 3); try { s.setFrozenRows(1); } catch(e){}
  return { rows: rows.length-1 };
}
// ---- AFERIÇÕES do Campo (pulverizador, perda na colheita, semeadura adubo/sementes) ----
// Mesmo formato KEY|JSON|ATUALIZADO (merge por chave, o mais recente vence) + colunas legíveis para consulta.
// O app manda o resumo pronto (campo "resumo"); excluídas ficam marcadas (del) para não voltarem de outro aparelho.
var AFER_SHEET = 'AFERICOES APP', STAND_SHEET = 'STAND APP', OCOR_SHEET = 'OCORRENCIAS APP', PROD_SHEET = 'PRODUTIVIDADE APP', BULAS_SHEET = 'BULAS APP', MIST_SHEET = 'MISTURAS APP', MONIT_SHEET = 'MONITORAMENTO APP', CHECK_SHEET = 'CHECKLIST APP';
// mapa KEY|JSON|ATUALIZADO (merge por chave, o mais recente vence) + colunas legíveis calculadas por linhaFn(registro)
function _writeMapAppLeg0_(name, map, cab, linhaFn){
  var inc = writeMapIncr_(name, map, cab, linhaFn); if (inc) return inc;
  map = map || {}; var b = ss(), s = b.getSheetByName(name) || b.insertSheet(name);
  var cur = readMapApp(name);
  for (var k in map){ var inc = map[k]; if(!inc || typeof inc!=='object') continue;
    var iu = +inc._u||0, lu = (cur[k] && +cur[k]._u)||0; if(!cur[k] || iu>=lu) cur[k]=inc; }
  var rows = [['KEY','JSON','ATUALIZADO'].concat(cab)];
  for (var kk in cur){ var r = cur[kk] || {}; rows.push([kk, JSON.stringify(r), r._u||''].concat(linhaFn(r))); }
  _keyTexto_(s, rows.length); regrava_(s, rows, 3 + cab.length); try { s.setFrozenRows(1); } catch(e){}
  return { rows: rows.length-1 };
}
function writeAfericoesApp(map){
  var TIPO = { aplicacao:'Aplicação (pulverizador)', colheita:'Colheita (perda)', adubo:'Semeadura: adubo', sementes:'Semeadura: sementes' };
  return writeMapAppLeg_(AFER_SHEET, map, ['DATA','TALHÃO','TIPO','MÁQUINA','IMPLEMENTO','RESULTADO','SITUAÇÃO'], function(r){
    return [T_(r.data), T_(r.talhaoNome||r.talhao), TIPO[r.tipo]||T_(r.tipo), T_(r.maq), T_(r.impl), T_(r.resumo), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- ANOTAÇÕES e OCORRÊNCIAS do Campo (climáticas, manutenção/melhorias, solo/fertilidade) ----
function writeOcorrenciasApp(map){
  var TIPO = { anotacao:'Anotação', climatica:'Climática', manutencao:'Manutenção/Melhorias', solo:'Solo/Fertilidade' };
  return writeMapAppLeg_(OCOR_SHEET, map, ['DATA','TALHÃO','TIPO','ATIVIDADE','EVENTO','SITUAÇÃO','AÇÃO / ANOTAÇÃO','ESTÁDIO','PERÍODO','FOTOS','QUEM','REGISTRO'], function(r){
    var fotos = (r.fotos || []).map(function(f){ return S(f && f.url); }).filter(String).join(' ');
    var per = r.ini ? (S(r.ini) + (r.fim && r.fim !== r.ini ? ' a ' + S(r.fim) : '')) : '';
    return [T_(r.data), T_(r.talhaoNome||r.talhao), TIPO[r.tipo]||T_(r.tipo), T_(r.ativ), T_(r.evento), T_(r.situacao), T_(r.acao||r.texto),
      T_(r.estadio), T_(per), T_(fotos), T_(r.quem), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- v328: MONITORAMENTO de pragas, doenças e daninhas (scouting) com GPS — antes ficava só no celular ----
// Mesmo formato KEY|JSON|ATUALIZADO + colunas legíveis. É o que alimenta o mapa de calor do app (lat/lng + nível/limiar).
function writeMonitApp(map){
  var CAT = { praga:'Praga', doenca:'Doença', daninha:'Daninha', outro:'Outro' };
  return writeMapAppLeg_(MONIT_SHEET, map, ['DATA','TALHÃO','CATEGORIA','ALVO','NÍVEL','UNIDADE','LIMIAR','AÇÃO','EFICÁCIA','LAT','LNG','PRECISÃO (m)','QUEM','OBS','REGISTRO'], function(r){
    return [T_(r.data), T_(r.talhaoNome||r.talhao), CAT[r.categoria]||T_(r.categoria), T_(r.alvo), T_(r.nivel), T_(r.unidade), T_(r.limiar), T_(r.acao), T_(r.eficacia),
      r.lat != null ? +r.lat : '', r.lng != null ? +r.lng : '', r.acc != null ? +r.acc : '', T_(r.quem), T_(r.obs), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- v340: CHECKLIST PRÉ-USO do operador (módulo Máquinas) — um registro por conferência; itens com problema abrem OS no app ----
function writeChecklistApp(map){
  var ST = { ok:'OK', prob:'PROBLEMA', na:'N/A' };
  return writeMapAppLeg_(CHECK_SHEET, map, ['DATA','HORA','MÁQUINA','OPERADOR','HORÍMETRO','RESULTADO','PROBLEMAS','ITENS','OBS','OS','FOTOS','REGISTRO'], function(r){
    var it = r.itens || [], probs = [], todos = [];
    for (var i = 0; i < it.length; i++){ var x = it[i] || {}; todos.push(S(x.nome) + ': ' + (ST[x.st] || S(x.st))); if (x.st === 'prob') probs.push(S(x.nome) + (x.obs ? ' (' + S(x.obs) + ')' : '')); }
    var fotos = (r.fotos || []).map(function(f){ return f && f.url ? f.url : ''; }).filter(Boolean).join('\n');
    return [T_(r.data), T_(r.hora), T_(r.maqNome || r.maq), T_(r.operador), r.hor != null && r.hor !== '' && +r.hor > 0 ? +r.hor : '', r.resultado === 'reprovado' ? 'REPROVADO' : 'APROVADO',
      T_(probs.join('; ')), T_(todos.join('; ')), T_(r.obs), T_(r.osId), T_(fotos), r.del ? 'EXCLUÍDO' : '']; });
}
// arquivo enviado pelo app → pasta ao lado da planilha (link de visualização para quem tiver o link)
function driveArquivo_(f, pastaNome, mimePadrao, nomePadrao){
  if (!f || !f.b64) return { url:'', erro:'arquivo sem conteúdo (o app mandou a foto vazia)' };   // v323: o motivo vai no log do app
  var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
  var pasta = _pasta(base, pastaNome);
  var blob = Utilities.newBlob(Utilities.base64Decode(S(f.b64)), S(f.mime) || mimePadrao, S(f.nome) || nomePadrao);
  var file = pasta.createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}   // os outros celulares abrem pelo link
  return { url:file.getUrl(), id:file.getId() };
}
// foto do Campo → pasta "Fotos do Campo"
function campoFoto_(f){ return driveArquivo_(f, 'Fotos do Campo', 'image/jpeg', 'campo-' + Date.now() + '.jpg'); }
// ---- BULAS dos produtos (módulo Preços): ingrediente ativo, concentração, pH, dose da bula, carência, reentrada, links ----
// KEY = nome do produto (como no PORTIFÓLIO). Bula/FISPQ em PDF vão para a pasta "Bulas" ao lado da planilha.
function writeBulasApp(map){
  return writeMapAppLeg_(BULAS_SHEET, map, ['PRODUTO','INGREDIENTE ATIVO','CONCENTRAÇÃO','pH CALDA','DOSE MÍN','DOSE MÁX','UN DOSE','CARÊNCIA (dias)','REENTRADA (h)','CLASSE TOX.','GRUPO / MODO DE AÇÃO','FORMULAÇÃO','REGISTRO MAPA','EMBALAGEM','BULA','FISPQ','OBS','REGISTRO'], function(r){
    var emb = (r.emb !== '' && r.emb != null && +r.emb > 0) ? (+r.emb + ' ' + S(r.embUn)).trim() : '';   // ex.: "5 L", "15 kg" (arredondar a calda pela embalagem)
    return [T_(r.produto), T_(r.ia), T_(r.conc), T_(r.ph), r.doseMin!==''&&r.doseMin!=null?+r.doseMin:'', r.doseMax!==''&&r.doseMax!=null?+r.doseMax:'', T_(r.doseUn),
      r.carencia!==''&&r.carencia!=null?+r.carencia:'', r.reentrada!==''&&r.reentrada!=null?+r.reentrada:'', T_(r.tox), T_(r.grupo), T_(r.form), (S(r.reg) ? "'" + S(r.reg) : ''), T_(emb), T_(r.bulaUrl), T_(r.fispqUrl), T_(r.obs), r.del ? 'EXCLUÍDA' : '']; });
}
function bulaArquivo_(f){ return driveArquivo_(f, 'Bulas', 'application/pdf', 'bula-' + Date.now() + '.pdf'); }
// ===== v351: LER A BULA EM PDF COM A IA → ficha da bula + aba "CATÁLOGO EXTRA" (produtos que faltam nos dados abertos do MAPA) =====
// payload __bulaIa: { produto, b64 (PDF escolhido no aparelho) | url (link do Drive já anexado na ficha), nome }.
// Devolve { bula:{campos da ficha}, extra:{registro no formato do catálogo}, resumo }. O registro vai para CATÁLOGO EXTRA
// (KEY = "r:<registro MAPA>" ou "p:<produto>"), que o app mescla ao catálogo em todo aparelho (chave catalogo_extra do doGet).
// v382: JSON cortado no meio (resposta da IA no limite de tokens) → fecha strings, listas e objetos abertos e tenta de novo
function _jsonRepara_(txt){ txt = String(txt || ''); var i = txt.lastIndexOf('{'); if (i < 0) return null;
  for (var tent = 0; tent < 40 && txt.length; tent++){
    var pilha = [], str = false, esc = false, t = txt;
    for (var k = 0; k < t.length; k++){ var ch = t[k]; if (str){ if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue; }
      if (ch === '"') str = true; else if (ch === '{' || ch === '[') pilha.push(ch === '{' ? '}' : ']'); else if (ch === '}' || ch === ']') pilha.pop(); }
    var fim = (str ? '"' : '') ; t = t.replace(/[,:\s]+$/, ''); if (str) t = t + '"'; t = t.replace(/,\s*$/, '');
    while (pilha.length) t += pilha.pop();
    try { return JSON.parse(t); } catch (e) {}
    var corte = Math.max(txt.lastIndexOf(','), txt.lastIndexOf('{'), txt.lastIndexOf('[')); if (corte <= 0) return null; txt = txt.slice(0, corte);
  }
  return null; }
var CATEXTRA_SHEET = 'CATÁLOGO EXTRA';
// v470 (Code.gs l): fotos da embalagem (JPEG/PNG, até 6) no lugar do PDF — bula, rótulo e FISPQ fotografados com o celular
function _iaImagens_(p){ var L = (p && Array.isArray(p.imgs)) ? p.imgs : []; var out = [], tot = 0;
  for (var i = 0; i < L.length && out.length < 6; i++){ var x = L[i] || {}; var b = S(x.b64); if (!b) continue; if (b.length > 6 * 1024 * 1024) return { erro:'foto grande demais (reduza no aparelho)' };
    var mime = /png/i.test(S(x.mime)) ? 'image/png' : 'image/jpeg'; tot += b.length; if (tot > 18 * 1024 * 1024) return { erro:'fotos somam mais de 18 MB — mande menos fotos' };
    out.push({ type:'image', source:{ type:'base64', media_type:mime, data:b } }); }
  return { blocos:out };
}
function bulaIa_(p){
  var key = iaChave_(); if (!key) return { erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script' };
  var produto = S(p && p.produto); if (!produto) return { erro:'produto não informado' };
  var blob = null, imgs = _iaImagens_(p); if (imgs.erro) return imgs; var fotos = imgs.blocos;   // v470: fotos da embalagem
  if (fotos.length){ }
  else if (p.b64){ try { blob = Utilities.newBlob(Utilities.base64Decode(S(p.b64)), 'application/pdf', S(p.nome) || 'bula.pdf'); } catch (e) { return { erro:'PDF ilegível' }; } }
  else if (p.url){ var m = String(p.url).match(/[-\w]{25,}/); if (!m) return { erro:'o link da bula precisa ser do Drive (anexe o PDF primeiro)' };
    try { blob = DriveApp.getFileById(m[0]).getBlob(); } catch (e) { return { erro:'não consegui abrir o PDF no Drive: ' + e }; } }
  else return { erro:'mande o PDF da bula (arquivo), o link dela no Drive ou fotos da embalagem' };
  var b64 = '';
  if (!fotos.length){ var bytes = blob.getBytes(); if (bytes.length > 20 * 1024 * 1024) return { erro:'PDF grande demais (máximo 20 MB)' };
    if (!(bytes.length > 4 && bytes[0] === 37 && bytes[1] === 80)) return { erro:'o arquivo não é um PDF' };
    b64 = Utilities.base64Encode(bytes); }
  // v382: resposta enxuta — alvos só pelo nome comum (até 15 por cultura), sem nome científico: bulas de herbicida com 20
  // culturas × 30 alvos estouravam o limite de saída (JSON cortado = "IA respondeu fora do formato") e demoravam demais.
  var system = 'Você lê a BULA (rótulo) de um agrotóxico ou produto agrícola registrado no Brasil, em PDF, para o sistema de uma fazenda de grãos. Responda SOMENTE com JSON válido, compacto (sem espaços nem quebras de linha desnecessários), sem comentários nem markdown. Números com ponto decimal. Se um campo não existir na bula, deixe vazio, 0 ou lista vazia. ' +
    'Formato: {"marca":"nome comercial","registro":"nº do registro no MAPA, só dígitos","titular":"empresa titular do registro","ingredientes":[{"nome":"nome comum do ingrediente ativo","grupo_quimico":"","conc":"ex.: 100 g/L"}],' +
    '"classe":"Herbicida|Fungicida|Inseticida|Acaricida|Acaricida/Inseticida|Nematicida|Regulador de Crescimento|Adjuvante|Fertilizante|Inoculante|Outro","formulacao":"sigla e nome, ex.: SC - Suspensão Concentrada","tox_categoria":"1 a 5 ou vazio","tox_texto":"ex.: Produto Pouco Tóxico","ambiental":"classe de periculosidade ambiental","grupo_resistencia":"ex.: HRAC A / IRAC 3A / FRAC 11","modo_acao":"","ph_calda":"","reentrada_horas":0,"embalagens":["ex.: 5 L"],' +
    '"culturas":[{"cultura":"nome da cultura como na bula","alvos":["nome comum do alvo"],"dose_min":0,"dose_max":0,"dose_un":"ex.: L/ha, mL/ha, g/ha, kg/ha, mL/100 kg de sementes","volume_calda":"ex.: 100 a 200 L/ha","carencia_dias":0,"num_aplicacoes":"","intervalo_dias":""}],' +
    '"obs":"compatibilidade, mistura, restrições — até 300 caracteres"}. Liste todas as culturas da tabela de indicações (até 30) e, em cada uma, até 15 alvos pelo NOME COMUM (sem nome científico; priorize os principais). Dose na unidade da bula (produto comercial, não ingrediente ativo). Carência em dias por cultura ("sem restrição" = 0).';
  var systemCurto = 'Você lê a BULA (rótulo) de um agrotóxico registrado no Brasil, em PDF. Responda SOMENTE com JSON válido e compacto, sem markdown. Formato: {"marca":"","registro":"só dígitos","titular":"","ingredientes":[{"nome":"","grupo_quimico":"","conc":""}],"classe":"","formulacao":"","tox_categoria":"","tox_texto":"","ambiental":"","grupo_resistencia":"","modo_acao":"","ph_calda":"","reentrada_horas":0,"embalagens":[],"culturas":[{"cultura":"","alvos":[],"dose_min":0,"dose_max":0,"dose_un":"","volume_calda":"","carencia_dias":0}],"obs":""}. Em culturas, liste só as 8 principais, SEM alvos (alvos:[]), com dose e carência.';
  // v467 (Code.gs j): RÓTULO / FICHA TÉCNICA de fertilizante, adjuvante, inoculante ou bioestimulante (sem ingrediente ativo de agrotóxico)
  var systemRotulo = 'Você lê o RÓTULO ou a FICHA TÉCNICA de um fertilizante (foliar, mineral, organomineral, bioestimulante), adjuvante, inoculante ou produto biológico registrado no Brasil (MAPA), em PDF, para o sistema de uma fazenda de grãos. Responda SOMENTE com JSON válido e compacto, sem markdown. Números com ponto decimal. Se um campo não existir, deixe vazio, 0 ou lista vazia. ' +
    'Formato: {"marca":"nome comercial","registro":"registro no MAPA como está no rótulo (ex.: SP-12345 10000-1)","titular":"empresa","ingredientes":[{"nome":"nutriente ou componente, ex.: Nitrogênio (N), Enxofre (S), Zinco (Zn), Boro (B), extrato de algas, L-aminoácidos","grupo_quimico":"fonte, ex.: sulfato, nitrato, quelato EDTA","conc":"garantia, ex.: 8% m/v ou 80 g/L"}],' +
    '"classe":"Fertilizante|Adjuvante|Inoculante|Bioestimulante|Outro","formulacao":"ex.: SL - líquido solúvel, SC - suspensão concentrada, pó solúvel","natureza_fisica":"fluido|sólido","densidade":"ex.: 1,25 g/mL","ph_produto":"pH do produto como no rótulo","ph_calda":"pH recomendado da calda, se houver","embalagens":["ex.: 20 L"],' +
    '"culturas":[{"cultura":"","alvos":[],"dose_min":0,"dose_max":0,"dose_un":"ex.: L/ha, mL/ha, kg/ha","volume_calda":"","carencia_dias":0,"num_aplicacoes":"","intervalo_dias":"","epoca":"estádio ou momento de aplicação"}],"obs":"compatibilidade, mistura e restrições (ex.: não misturar com produtos alcalinos, cálcio, cobre; fazer teste de compatibilidade) — até 300 caracteres"}. ' +
    'Liste todos os nutrientes garantidos e os componentes declarados (algas, aminoácidos, ácidos húmicos…). Doses na unidade do rótulo. Carência de fertilizante costuma ser 0.';
  var rotulo = S(p.tipo) === 'rotulo';
  var doc = fotos.length ? null : { type:'document', source:{ type:'base64', media_type:'application/pdf', data:b64 } }, pergunta = (rotulo ? 'Extraia os dados deste rótulo / ficha técnica.' : 'Extraia os dados desta bula.') + (fotos.length ? ' São ' + fotos.length + ' foto(s) da embalagem: leia o texto impresso (garantias, natureza física, densidade, instruções de uso, registro).' : '') + ' O produto no sistema chama-se "' + produto.replace(/"/g, '') + '".';
  var conteudo = (fotos.length ? fotos : [doc]).concat([{ type:'text', text:pergunta }]);
  var chamada = function(sys, maxTok){   // devolve { d } ou { erro }
    var payload = { model:IA_MODELO, max_tokens:maxTok, system:sys, messages:[{ role:'user', content:conteudo }] };
    var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
    catch (e) { return { erro:'IA sem resposta: ' + e }; }
    var code = resp.getResponseCode(), body = resp.getContentText();
    if (code !== 200){ var em = ''; try { em = JSON.parse(body).error.message; } catch (e2) {} return { erro:'IA recusou (HTTP ' + code + '): ' + (em || body).slice(0, 200) }; }
    var j; try { j = JSON.parse(body); } catch (e3) { return { erro:'IA respondeu fora do formato' }; }
    var texto = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim();
    texto = texto.slice(texto.indexOf('{'));
    var d; try { d = JSON.parse(texto.slice(0, texto.lastIndexOf('}') + 1)); } catch (e4) { d = _jsonRepara_(texto); }
    if (!d) return { erro:(j.stop_reason === 'max_tokens') ? 'bula muito longa: a resposta da IA foi cortada' : 'IA respondeu fora do formato', cortada:j.stop_reason === 'max_tokens' };
    if (j.stop_reason === 'max_tokens') d._cortada = true;
    return { d:d };
  };
  var c1 = chamada(rotulo ? systemRotulo : system, rotulo ? 6000 : 12000), d = c1.d, aviso = '';
  if (!d){ var c2 = chamada(rotulo ? systemRotulo : systemCurto, 4000); if (!c2.d) return { erro:c1.erro + ' (tentei de novo só com a ficha: ' + c2.erro + ')' }; d = c2.d; aviso = rotulo ? '' : 'Bula extensa: a IA preencheu a ficha e as doses das principais culturas, sem a lista de alvos (' + c1.erro + ').'; }
  else if (d._cortada) aviso = 'Bula extensa: a lista de culturas/alvos pode ter ficado incompleta.';
  var r = _bulaIaSaneia_(d, produto, rotulo);
  if (r.erro && !rotulo && /ingrediente ativo/.test(r.erro)){   // v467: bula sem ingrediente ativo → deve ser rótulo de fertilizante/adjuvante: lê de novo como rótulo
    var c3 = chamada(systemRotulo, 6000); if (c3.d){ var r3 = _bulaIaSaneia_(c3.d, produto, true); if (!r3.erro){ r = r3; rotulo = true; aviso = 'O PDF não é bula de agrotóxico: foi lido como rótulo de fertilizante / adjuvante.'; } } }
  if (r.erro) return r; if (aviso) r.aviso = aviso;
  try { var ex = {}; ex[r.extra.key] = r.extra; var lkx = LockService.getScriptLock(); if (!lkx.tryLock(8000)) throw new Error('planilha ocupada'); try { writeMapApp(CATEXTRA_SHEET, ex); } finally { lkx.releaseLock(); } } catch (e) { r.aviso = (r.aviso ? r.aviso + ' · ' : '') + 'catálogo extra não gravado: ' + e; }   // v429: grava com a trava (o resto da leitura da bula roda fora dela)
  return r;
}
// só aceita o que faz sentido; monta a ficha (campos de BULA_CAMPOS do app) e o registro do catálogo (formato do produtos.json)
function _bulaIaSaneia_(d, produto, rotulo){ d = d && typeof d === 'object' ? d : {};
  var num = function(v){ return _numIa_(S(v).replace(/[^\d.,\-]/g, '')); };   // v429: "0.5" é meio, não cinco (ponto decimal do prompt)
  var ings = (Array.isArray(d.ingredientes) ? d.ingredientes : []).map(function(x){ x = x || {}; return { nome:S(x.nome).slice(0, 80), grupo:S(x.grupo_quimico).slice(0, 60), conc:S(x.conc).slice(0, 30) }; }).filter(function(x){ return x.nome; });
  if (!ings.length && !rotulo) return { erro:'a IA não encontrou o ingrediente ativo na bula' };
  if (rotulo && !ings.length && !S(d.classe) && !(Array.isArray(d.culturas) && d.culturas.length)) return { erro:'a IA não encontrou composição, classe nem doses no rótulo' };
  var culturas = (Array.isArray(d.culturas) ? d.culturas : []).map(function(c){ c = c || {}; return { cultura:S(c.cultura).slice(0, 60), alvos:(Array.isArray(c.alvos) ? c.alvos : []).map(function(a){ if (typeof a === 'string') return [S(a).slice(0, 80), '']; a = a || {}; return [S(a.alvo).slice(0, 80), S(a.nome_cientifico).slice(0, 80)]; }).filter(function(a){ return a[0]; }),   // v382: alvo pode vir só como texto
      doseMin:num(c.dose_min), doseMax:num(c.dose_max), doseUn:S(c.dose_un).slice(0, 30), calda:S(c.volume_calda).slice(0, 60), carencia:num(c.carencia_dias), nApl:S(c.num_aplicacoes).slice(0, 30), intervalo:S(c.intervalo_dias).slice(0, 30) }; }).filter(function(c){ return c.cultura; });
  var dmin = 0, dmax = 0, dun = '', car = null; culturas.forEach(function(c){ if (c.doseMin > 0 && (!dmin || c.doseMin < dmin)) dmin = c.doseMin; if (c.doseMax > dmax) dmax = c.doseMax; if (!dun && c.doseUn) dun = c.doseUn; if (c.carencia > 0 && (car == null || c.carencia > car)) car = c.carencia; });
  var toxCat = S(d.tox_categoria).replace(/\D/g, '').slice(0, 1), toxTxt = S(d.tox_texto).slice(0, 80), tox = toxCat ? (toxCat + (toxTxt ? ' — ' + toxTxt : '')) : toxTxt;
  var reg = rotulo ? S(d.registro).replace(/\s+/g, ' ').slice(0, 30) : S(d.registro).replace(/\D/g, '').slice(0, 8), marca = S(d.marca).slice(0, 80) || produto, emb = S((d.embalagens || [])[0]), me = emb.match(/^(\d+(?:[.,]\d+)?)\s*([A-Za-z]+)/);
  var ficha = { ia:ings.map(function(x){ return x.nome; }).join(' + '), conc:ings.map(function(x){ return x.conc; }).filter(Boolean).join(' + '), ph:S(d.ph_calda).slice(0, 30), doseMin:dmin || '', doseMax:dmax || '', doseUn:dun,
    carencia:car == null ? '' : car, reentrada:num(d.reentrada_horas) || '', tox:tox, grupo:[S(d.classe), S(d.grupo_resistencia), S(d.modo_acao)].filter(Boolean).join(' · ').slice(0, 120), form:S(d.formulacao).slice(0, 60), reg:reg,
    emb:me ? num(me[1]) : '', embUn:me ? me[2] : '', obs:S(d.obs).slice(0, 300) };
  if (rotulo){ if (!ficha.form && S(d.natureza_fisica)) ficha.form = /fluid|liq/i.test(S(d.natureza_fisica)) ? 'SL - líquido' : 'pó / granulado'; if (!ficha.ph) ficha.ph = S(d.ph_calda).slice(0, 30); }
  var extra = { key:reg ? 'r:' + reg : 'p:' + produto.toUpperCase(), r:reg || ('BULA-' + produto.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 30)), m:[marca].concat(marca.toUpperCase() !== produto.toUpperCase() ? [produto] : []), f:ficha.form,
    ia:ings.map(function(x){ return x.nome + (x.grupo ? ' (' + x.grupo + ')' : '') + (x.conc ? ' (' + x.conc + ')' : ''); }).join(' + '), t:S(d.titular).slice(0, 100), c:S(d.classe).slice(0, 40) || 'Outro',
    tox:toxCat ? 'Categoria ' + toxCat + (toxTxt ? ' – ' + toxTxt : '') : toxTxt, amb:S(d.ambiental).slice(0, 80), org:'', ma:S(d.modo_acao).slice(0, 60), cu:culturas.map(function(c){ return c.cultura; }),
    alvos:{}, doses:culturas.map(function(c){ return { cu:c.cultura, min:c.doseMin, max:c.doseMax, un:c.doseUn, calda:c.calda, car:c.carencia, nApl:c.nApl, int:c.intervalo }; }), fonte:'bula lida pela IA', produto:produto, _u:Date.now() };
  culturas.forEach(function(c){ if (c.alvos.length) extra.alvos[c.cultura] = c.alvos; });
  var resumo = ficha.ia + (reg ? ' · reg. ' + reg : '') + ' · ' + culturas.length + ' cultura(s), ' + culturas.reduce(function(s, c){ return s + c.alvos.length; }, 0) + ' alvo(s)';
  var out = { bula:ficha, extra:extra, resumo:resumo };
  if (rotulo){   // v467: pH e densidade do produto (rótulo) valem para a mistura como se viessem da FISPQ (o app guarda em fq se não houver FISPQ)
    var phP = S(d.ph_produto).slice(0, 80), mm = phP.replace(/\d+(?:[.,]\d+)?\s*%/g, '').match(/\d+(?:[.,]\d+)?/g), phN = 0;
    if (mm && mm.length){ var vals = mm.slice(0, 2).map(function(x){ return +String(x).replace(',', '.'); }).filter(function(x){ return x > 0 && x <= 14; }); if (vals.length) phN = Math.round((vals.reduce(function(a, b){ return a + b; }, 0) / vals.length) * 10) / 10; }
    out.fqRotulo = { ph:phP, phNum:phN, densidade:S(d.densidade).slice(0, 60), estado:S(d.natureza_fisica).slice(0, 20), obsMistura:S(d.obs).slice(0, 220), fonte:'rótulo' };
    out.comp = ings.map(function(x){ return { nome:x.nome, conc:x.conc, grupo:x.grupo }; });   // v469 (Code.gs k): nutrientes e componentes para o cadastro de composição do app
    out.resumo = ficha.ia + (reg ? ' · reg. ' + reg : '') + (phP ? ' · pH ' + phP : '') + ' · ' + culturas.length + ' cultura(s)'; }
  return out;
}
// ===== v357: PARECER DA IA SOBRE A MISTURA DE TANQUE (compatibilidade da calda) =====
// ===== v421: LANÇAMENTO POR VOZ — payload __vozIa: { texto, maquinas:[{id, nome, grupo}] } → { campos:{tipo, maq, hor, litros, comb, origem, valor, desc} } =====
function vozIa_(p){ p = p || {};
  var key = iaChave_(); if (!key) return { erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script' };
  var texto = S(p.texto).slice(0, 400); if (!texto) return { erro:'sem texto' };
  var maqs = (Array.isArray(p.maquinas) ? p.maquinas : []).slice(0, 120).map(function(m){ m = m || {}; return { id:S(m.id).slice(0, 60), nome:S(m.nome).slice(0, 80), grupo:S(m.grupo).slice(0, 40) }; }).filter(function(m){ return m.id && m.nome; });
  var system = 'Você recebe a transcrição de um áudio curto de um operador de fazenda no Brasil, falando sobre uma máquina agrícola: abastecimento (litros, horímetro/odômetro, combustível, tanque da fazenda ou posto, valor) ou uma quebra/serviço (ordem de serviço). ' +
    'Identifique a máquina pela lista enviada (nome, apelido parcial, número do modelo ou grupo + número). Converta números por extenso em dígitos. ' +
    'Responda SOMENTE com JSON válido, sem markdown: {"tipo":"abast|os|desconhecido","maq":"<id exato da lista ou vazio>","hor":<número ou null>,"litros":<número ou null>,"comb":"Diesel S10|Diesel S500|Arla 32|Gasolina|Etanol|","origem":"tanque|posto","valor":<número ou null>,"desc":"<para os: o que aconteceu, curto; senão vazio>","confianca":<0 a 1>}. ' +
    'Se a máquina não estiver clara, deixe "maq" vazio. Não invente números que não foram ditos.';
  var payload = { model:IA_MODELO, max_tokens:400, system:system, messages:[{ role:'user', content:JSON.stringify({ texto:texto, maquinas:maqs }) }] };
  var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
  catch (e) { return { erro:'IA sem resposta: ' + e }; }
  var code = resp.getResponseCode(), body = resp.getContentText();
  if (code !== 200) return { erro:'IA recusou (HTTP ' + code + '): ' + body.slice(0, 160) };
  var d; try { var j = JSON.parse(body), tx = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim(); d = JSON.parse(tx.slice(tx.indexOf('{'), tx.lastIndexOf('}') + 1)); }
  catch (e) { return { erro:'IA respondeu fora do formato' }; }
  d = d && typeof d === 'object' ? d : {};
  var ids = {}; maqs.forEach(function(m){ ids[m.id] = 1; }); var maq = ids[S(d.maq)] ? S(d.maq) : '';
  var tipo = /^os$/i.test(S(d.tipo)) ? 'os' : /abast/i.test(S(d.tipo)) ? 'abast' : '';
  var comb = ['Diesel S10','Diesel S500','Arla 32','Gasolina','Etanol'].indexOf(S(d.comb)) >= 0 ? S(d.comb) : '';
  var num = function(v){ var n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) && n > 0 ? n : null; };
  return { campos:{ tipo:tipo, maq:maq, hor:num(d.hor), litros:num(d.litros), comb:comb, origem:/posto/i.test(S(d.origem)) ? 'posto' : 'tanque', valor:num(d.valor), desc:S(d.desc).slice(0, 200), confianca:num(d.confianca) || 0, modelo:IA_MODELO } }; }
// ===== v423: ÁUDIO DO WHATSAPP — payload __vozAudio: { nome, mime, b64, maquinas:[{id, nome, grupo}] } → { texto, campos } =====
// O app manda o áudio exportado do WhatsApp (.opus/.ogg/.m4a, em base64, no máximo ~6 MB). O Gemini transcreve (precisa de
// GEMINI_KEY nas Propriedades do Script — chave do Google AI Studio) e a IA de texto (vozIa_) padroniza como na v421.
// Sem ANTHROPIC_KEY o texto volta mesmo assim e o app interpreta sozinho. Nada é gravado na planilha.
var GEMINI_MODELO = 'gemini-2.5-flash', GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
function geminiChave_(){ try { return S(PropertiesService.getScriptProperties().getProperty('GEMINI_KEY')); } catch (e) { return ''; } }
function vozAudio_(p){ p = p || {};
  var key = geminiChave_(); if (!key) return { erro:'transcrição desligada: falta GEMINI_KEY nas Propriedades do Script' };
  var b64 = S(p.b64).replace(/^data:[^,]*,/, ''); if (!b64) return { erro:'sem áudio' };
  if (b64.length > 8 * 1024 * 1024) return { erro:'áudio grande demais (máx. ~6 MB)' };
  var mime = S(p.mime) || 'audio/ogg'; if (!/^audio\//.test(mime)) mime = 'audio/ogg';
  var prompt = 'Transcreva este áudio em português do Brasil. É um operador de fazenda falando sobre uma máquina agrícola (abastecimento, horímetro, litros, quebra). ' +
    'Responda SOMENTE com o texto transcrito, sem comentários. Números em dígitos quando forem claramente números. Se não houver fala, responda vazio.';
  var body = { contents:[{ parts:[{ text:prompt }, { inline_data:{ mime_type:mime, data:b64 } }] }], generationConfig:{ temperature:0, maxOutputTokens:400 } };
  var resp; try { resp = UrlFetchApp.fetch(GEMINI_URL + GEMINI_MODELO + ':generateContent', { method:'post', contentType:'application/json', headers:{ 'x-goog-api-key':key }, payload:JSON.stringify(body), muteHttpExceptions:true }); }
  catch (e) { return { erro:'transcrição sem resposta: ' + e }; }
  var code = resp.getResponseCode(), txt = resp.getContentText();
  if (code !== 200) return { erro:'transcrição recusada (HTTP ' + code + '): ' + txt.slice(0, 160) };
  var texto = ''; try { var j = JSON.parse(txt); texto = (((j.candidates || [])[0] || {}).content || {}).parts; texto = (texto || []).map(function(x){ return x.text || ''; }).join(' ').trim(); } catch (e) { return { erro:'transcrição fora do formato' }; }
  texto = texto.replace(/\s+/g, ' ').slice(0, 600);
  if (!texto) return { erro:'não ouvi fala neste áudio' };
  var out = { texto:texto, modelo:GEMINI_MODELO };
  try { var vz = vozIa_({ texto:texto, maquinas:p.maquinas }); if (vz && vz.campos) out.campos = vz.campos; } catch (e) {}
  return out; }
// ===== v425: ASSISTENTE — payload __assistenteIa: { pergunta, historico:[{q,a}], resumo:{...números do app...} } → { resposta } =====
// O app monta o resumo (financeiro, resultados, estoque, campo, máquinas, chuva, câmbio) só com o que o usuário pode ver.
// A IA responde em português, curta, usando SOMENTE os números do resumo, e termina com "Fonte: <tela>". Nada é gravado.
function assistenteIa_(p){ p = p || {};
  var key = iaChave_(); if (!key) return { erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script' };
  var perg = S(p.pergunta).slice(0, 500); if (!perg) return { erro:'sem pergunta' };
  var rs = ''; try { rs = JSON.stringify(p.resumo || {}); } catch (e) { rs = '{}'; } if (rs.length > 80000) rs = rs.slice(0, 80000);
  var hist = (Array.isArray(p.historico) ? p.historico : []).slice(-4);
  var system = 'Você é o Assistente do app de gestão de uma fazenda de grãos no Brasil. Fala com a dona da fazenda, que não é da área de informática. ' +
    'Responda em português do Brasil, curto e direto (até ~120 palavras). Use SOMENTE os números do RESUMO em JSON enviado junto: são os dados do app neste momento. ' +
    'Formate valores como R$ 12.345 (sem centavos quando grande) e datas como dd/mm. Quando listar, no máximo 6 linhas começando com "- ". Pode usar **negrito** para o número principal; nada de tabelas ou outro markdown. ' +
    'Termine SEMPRE com uma linha "Fonte: <tela do app>" dizendo de que parte do resumo tirou (ex.: Financeiro → Títulos; Resultados → Painel da safra; Estoque; Campo → Avisos; Máquinas → Frota; Chuva). ' +
    'Se a informação não estiver no resumo, diga que o app não tem esse dado aqui e sugira em qual tela olhar. Nunca invente números nem faça contas que o resumo não sustente; se somar, mostre as parcelas.';
  var messages = []; hist.forEach(function(h){ if (h && h.q && h.a){ messages.push({ role:'user', content:S(h.q).slice(0, 500) }); messages.push({ role:'assistant', content:S(h.a).slice(0, 1500) }); } });
  // v431b: se a IA voltar sem texto, tenta de novo com o resumo enxuto (listas cortadas em 6 itens) e guarda o motivo (stop_reason) para o log
  var tentativa = function(rsX, maxTok){
    var msgs = messages.concat([{ role:'user', content:'RESUMO (JSON):\n' + rsX + '\n\nPERGUNTA: ' + perg }]);
    var payload = { model:IA_MODELO, max_tokens:maxTok, system:system, messages:msgs };
    var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
    catch (e) { return { erro:'IA sem resposta: ' + e }; }
    var code = resp.getResponseCode(), body = resp.getContentText();
    if (code !== 200) return { erro:'IA recusou (HTTP ' + code + '): ' + body.slice(0, 160) };
    var j; try { j = JSON.parse(body); } catch (e) { return { erro:'IA respondeu fora do formato' }; }
    var blocos = Array.isArray(j.content) ? j.content : [], texto = blocos.filter(function(c){ return !c.type || c.type === 'text'; }).map(function(c){ return c.text || ''; }).join('').trim();
    if (texto) return { resposta:texto.slice(0, 3000), modelo:IA_MODELO, stop:S(j.stop_reason) };
    var diag = 'stop=' + S(j.stop_reason) + ' blocos=' + (blocos.map(function(c){ return c.type; }).join(',') || 'nenhum') + ' tokens=' + ((j.usage && j.usage.input_tokens) || '?') + '/' + ((j.usage && j.usage.output_tokens) || '?') + ' tam=' + rsX.length;
    return { erro:(j.stop_reason === 'refusal' ? 'a IA recusou responder (filtro de segurança) · ' : 'IA respondeu vazio · ') + diag, vazio:true }; };
  var r1 = tentativa(rs, 1000); if (!r1.erro) return r1;
  if (!r1.vazio) return r1;
  var compacto = ''; try { compacto = JSON.stringify(_astCompacta_(p.resumo || {}, 0)); } catch (e) { compacto = '{}'; }
  var r2 = tentativa(compacto.slice(0, 30000), 1000); if (!r2.erro) { r2.compacto = 1; return r2; }
  return { erro:r2.erro + ' (1ª tentativa: ' + r1.erro + ')' }; }
// listas cortadas em 6 itens, textos em 160 letras, até 5 níveis — para a 2ª tentativa do Assistente
function _astCompacta_(o, prof){ if (prof > 5) return null; if (Array.isArray(o)) return o.slice(0, 6).map(function(x){ return _astCompacta_(x, prof + 1); });
  if (o && typeof o === 'object'){ var out = {}, n = 0; for (var k in o){ if (n++ > 40) break; out[k] = _astCompacta_(o[k], prof + 1); } return out; }
  if (typeof o === 'string') return o.slice(0, 160); return o; }
// v489 (Code.gs n): regras por GRUPO QUÍMICO (mecanismo de ação) — a IA identifica o grupo de cada ativo (HRAC/FRAC/IRAC) e aplica
// as regras a TODOS os produtos do grupo, não só ao nome citado. Cada par sai com o TIPO (antagonismo, sinergismo, fitotoxicidade,
// físico-química ou nenhum) e o grupo envolvido; "grupos" traz o mecanismo de cada produto. O app mostra num quadro próprio.
var REGRAS_GRUPO_ = ' REGRAS POR GRUPO QUÍMICO: identifique o mecanismo de ação de cada princípio ativo (HRAC para herbicidas, FRAC para fungicidas, IRAC para inseticidas) e aplique as regras abaixo a TODOS os produtos do grupo. ' +
  'ANTAGONISMO: graminicida inibidor de ACCase (cletodim, haloxifope, quizalofope, setoxidim, fenoxaprope) com auxínico (2,4-D, dicamba), bentazona ou inibidores de PROTOX (fomesafem, lactofem, saflufenacil) perde eficácia no capim — aplicar separado, com alguns dias de intervalo. ' +
  'ACCase com inibidor de ALS (imazetapir, clorimurom e demais sulfonilureias e imidazolinonas): antagonismo de efeito variável (o ALS trava o crescimento e reduz a translocação do graminicida) — separar 5 a 7 dias, ou dose cheia + adjuvante em capim jovem. ' +
  'ACCase ou glufosinato com glifosato: possível antagonismo em algumas gramíneas. Glifosato com cátions (Ca, Mg, Fe, Mn, Zn, Cu), fertilizantes foliares com micronutrientes ou água dura: quelatação e perda de efeito — sulfato de amônio, ou aplicar separado. ' +
  'Fungicidas químicos (multissítios, cúpricos, triazóis) com biológicos (Trichoderma, Bacillus, Beauveria, Metarhizium) e baculovírus: antagonismo — separar. Piretroides e organofosforados em calda com pH acima de 8: hidrólise (perda de efeito). ' +
  'FITOTOXICIDADE: no milho, sulfonilureias (nicosulfurom e afins) com organofosforados (clorpirifós etc.) queimam a cultura — respeitar o intervalo da bula. Cúpricos em calda ácida; óleo mineral com produtos de alta carga de solvente em calor forte. ' +
  'SINERGISMO (cite como ponto a favor, sem alarme): triazina (atrazina) com inibidor de HPPD (mesotriona, tembotriona); paraquate com diurom ou atrazina; glifosato com 2,4-D ou saflufenacil em buva; triazol com estrobilurina; carboxamida (SDHI) com estrobilurina e triazol; multissítio (mancozebe, clorotalonil) com sistêmico; piretroide com neonicotinoide; inseticida fisiológico (diflubenzurom) com adulticida. ' +
  'Em cada par preencha "tipo" (antagonismo | sinergismo | fitotoxicidade | fisico_quimica | nenhum) e "grupo" (os grupos envolvidos, ex.: "ACCase × ALS", "triazol + estrobilurina"). Em "grupos" dê o mecanismo de cada produto (sigla e nome, ex.: "FRAC 3 · triazol (DMI)"). Regra de ouro: na dúvida, recomende separar e fazer o teste da jarra, e nunca afirme que uma mistura é segura só porque não aparece nesta lista. ';
// payload __misturaIa: { id, cultura, alvo, calda, adjuvante, produtos:[{produto, ativo, classe, formulacao, tipo, ph, conc, grupo, obs, dose, un}], regras:[...], historico }.
// Devolve { parecer:{ risco, veredito, resumo, pontos:[], jarra, pares:[{a,b,risco,motivo,fazer}], ordem:[produtos], ph, avisos:[], modelo } }. Nada é gravado na planilha:
// v462 (Code.gs g): a IA avalia a CALDA INTEIRA (veredito + pontos-chave + o que observar no teste da jarra), além dos pares.
// o app guarda o parecer na recomendação (e o risco vai para a aba MISTURAS APP quando a aplicação é aprovada).
function misturaIa_(p){
  var key = iaChave_(); if (!key) return { erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script' };
  var prods = (p && Array.isArray(p.produtos) ? p.produtos : []).map(function(x){ x = x || {}; var o = { produto:S(x.produto).slice(0, 80), ativo:S(x.ativo).slice(0, 160), classe:S(x.classe).slice(0, 40), formulacao:S(x.formulacao).slice(0, 60), ph:S(x.ph).slice(0, 30), conc:S(x.conc).slice(0, 60), grupo:S(x.grupo).slice(0, 120), obs:S(x.obs).slice(0, 300), dose:N(x.dose), un:S(x.un).slice(0, 10) };
    var f = x.fispq; if (f && typeof f === 'object'){ var L = function(a){ return (Array.isArray(a) ? a : []).map(function(s){ return S(s).slice(0, 80); }).filter(Boolean).slice(0, 10); };   // v463: dados da FISPQ (seções 3, 9 e 10)
      o.fispq = { ph_produto:S(f.ph).slice(0, 80), densidade:S(f.densidade).slice(0, 60), solubilidade_agua:S(f.solubilidade).slice(0, 120), ponto_fulgor:S(f.pontoFulgor).slice(0, 60), inflamavel:!!f.inflamavel, corrosivo:!!f.corrosivo, oxidante:!!f.oxidante, solventes:L(f.solventes), materiais_incompativeis:L(f.incompativeis), reacoes_perigosas:S(f.reacoes).slice(0, 220), obs_mistura:S(f.obsMistura).slice(0, 220) }; }
    return o; }).filter(function(x){ return x.produto; });
  if (prods.length < 2) return { erro:'mande pelo menos 2 produtos' };
  var nomes = prods.map(function(x){ return x.produto; });
  var system = 'Você é engenheiro(a) agrônomo(a) especialista em tecnologia de aplicação e mistura de tanque de defensivos, fertilizantes foliares e adjuvantes no Brasil. Avalie a compatibilidade FÍSICA (floculação, precipitação, separação, espuma, entupimento) e QUÍMICA (hidrólise por pH, degradação, perda de efeito, fitotoxicidade) da calda descrita, usando as fichas das bulas enviadas (formulação, ingredientes ativos, pH ideal, observações de compatibilidade) e o conhecimento técnico. ' +
    'Quando um produto trouxer "fispq" (dados da FISPQ: pH do produto, solubilidade, solventes, materiais incompatíveis, reatividade), use-os como fonte principal para a compatibilidade física e química e cite-os no motivo. ' +
    'Avalie primeiro a CALDA COMPLETA como um conjunto (todos os produtos juntos, nas doses e no volume de calda informados: carga total de formulações, óleo + fungicidas, número de produtos, pH resultante, condições de aplicação), e só depois cada par. ' +
    'Responda SOMENTE com JSON válido, sem markdown: {"veredito":"aprovada|cuidados|nao_recomendada","risco":"baixo|medio|alto","resumo":"veredito da calda inteira em até 220 caracteres, linguagem simples e direta","pontos":["até 5 pontos-chave da calda inteira (o que pesa a favor e contra), até 140 caracteres cada"],"jarra":"o que observar no teste da jarra desta calda, até 160 caracteres","pares":[{"a":"produto","b":"produto","risco":"baixo|medio|alto","tipo":"antagonismo|sinergismo|fitotoxicidade|fisico_quimica|nenhum","grupo":"grupos envolvidos, até 60 caracteres","motivo":"até 160 caracteres","fazer":"o que fazer, até 160 caracteres"}],"grupos":[{"produto":"nome","grupo":"sigla HRAC/FRAC/IRAC e nome do mecanismo, até 60 caracteres"}],"ordem":["nome de cada produto na ordem de adição no tanque"],"ph":"faixa de pH recomendada para a calda e como corrigir, até 120 caracteres","avisos":["até 3 avisos curtos"]}. ' +
    '"veredito": aprovada = pode misturar normalmente; cuidados = pode misturar seguindo os cuidados listados; nao_recomendada = aplicar separado ou trocar produto. ' +
    'Use exatamente os nomes de produto recebidos. Inclua em "pares" TODOS os pares; se um par não tem problema conhecido, risco "baixo" com motivo curto. Quando faltar informação (formulação ou ativo desconhecidos), diga isso no motivo e não invente. Não há garantia sem teste da jarra: lembre isso em "avisos".' + REGRAS_GRUPO_;
  var dados = { cultura:S(p.cultura).slice(0, 60), alvo:S(p.alvo).slice(0, 80), volume_calda_L_ha:N(p.calda), adjuvante_ph_informado:S(p.adjuvante).slice(0, 120), produtos:prods, avisos_das_regras_do_app:(Array.isArray(p.regras) ? p.regras : []).slice(0, 12).map(function(s){ return S(s).slice(0, 240); }), historico_na_fazenda:S(p.historico).slice(0, 300) };
  // v464 (Code.gs i): resposta cresce com o nº de pares (7 produtos = 21 pares) — limite de saída proporcional, JSON cortado é
  // reparado (_jsonRepara_) e, se ainda assim não der, segunda chamada compacta (só pares com risco médio/alto, textos curtos).
  var nPar = prods.length * (prods.length - 1) / 2, maxTok = Math.min(12000, 2500 + 450 * nPar);
  var chamada = function(sys, mt){   // devolve { d, cortada } ou { erro }
    var payload = { model:IA_MODELO, max_tokens:mt, system:sys, messages:[{ role:'user', content:JSON.stringify(dados) }] };
    var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
    catch (e) { return { erro:'IA sem resposta: ' + e }; }
    var code = resp.getResponseCode(), body = resp.getContentText();
    if (code !== 200){ var em = ''; try { em = JSON.parse(body).error.message; } catch (e2) {} return { erro:'IA recusou (HTTP ' + code + '): ' + (em || body).slice(0, 160) }; }
    var j; try { j = JSON.parse(body); } catch (e3) { return { erro:'IA respondeu fora do formato (resposta ilegível)' }; }
    var texto = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim(); texto = texto.slice(texto.indexOf('{'));
    var d; try { d = JSON.parse(texto.slice(0, texto.lastIndexOf('}') + 1)); } catch (e4) { d = _jsonRepara_(texto); }
    var cortada = j.stop_reason === 'max_tokens';
    if (!d) return { erro:cortada ? 'resposta da IA cortada no limite de tamanho (' + mt + ' tokens, ' + nPar + ' pares)' : 'IA respondeu fora do formato (' + texto.slice(0, 60).replace(/\s+/g, ' ') + '…)', cortada:cortada };
    return { d:d, cortada:cortada };
  };
  var c1 = chamada(system, maxTok), d = c1.d, aviso = '';
  if (!d){
    var systemCurto = system.replace('Inclua em "pares" TODOS os pares; se um par não tem problema conhecido, risco "baixo" com motivo curto.', 'Em "pares" liste SÓ os pares com risco medio ou alto ou com sinergismo (omita os demais de risco baixo), com "motivo" e "fazer" de até 90 caracteres.');
    var c2 = chamada(systemCurto, 4000);
    if (!c2.d) return { erro:c1.erro + ' · 2ª tentativa compacta: ' + c2.erro };
    d = c2.d; aviso = 'Calda com muitos produtos: a IA listou só os pares com risco médio ou alto (' + c1.erro + ').';
  } else if (c1.cortada) aviso = 'A resposta da IA foi cortada no fim: a lista de pares pode estar incompleta.';
  var r = _misturaIaSaneia_(d, nomes); if (r.erro) return r;
  r.parecer.modelo = IA_MODELO; if (aviso) r.aviso = aviso;
  return r;
}
// só aceita o que faz sentido: risco em {baixo, medio, alto}; pares e ordem só com os produtos enviados; textos curtos
function _misturaIaSaneia_(d, nomes){ d = d && typeof d === 'object' ? d : {};
  var norm = function(s){ return S(s).toUpperCase().replace(/\s+/g, ' ').trim(); }, mapa = {}; nomes.forEach(function(n){ mapa[norm(n)] = n; });
  var nome = function(s){ var k = norm(s); if (mapa[k]) return mapa[k]; var hit = nomes.filter(function(n){ return k && (norm(n).indexOf(k) >= 0 || k.indexOf(norm(n)) >= 0); }); return hit.length === 1 ? hit[0] : ''; };
  var risco = function(s){ s = S(s).toLowerCase().replace(/é/g, 'e'); return /alto/.test(s) ? 'alto' : /medio|moderad/.test(s) ? 'medio' : /baixo/.test(s) ? 'baixo' : ''; };
  var tipo = function(s){ s = S(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return /antag/.test(s) ? 'antagonismo' : /sinerg/.test(s) ? 'sinergismo' : /fitot/.test(s) ? 'fitotoxicidade' : /fisic|quimic|incompat/.test(s) ? 'fisico_quimica' : 'nenhum'; };   // v489
  var pares = (Array.isArray(d.pares) ? d.pares : []).map(function(x){ x = x || {}; return { a:nome(x.a), b:nome(x.b), risco:risco(x.risco) || 'baixo', tipo:tipo(x.tipo), grupo:S(x.grupo).slice(0, 80), motivo:S(x.motivo).slice(0, 200), fazer:S(x.fazer).slice(0, 200) }; }).filter(function(x){ return x.a && x.b && x.a !== x.b; }).slice(0, 28);
  pares.forEach(function(x){ if (x.tipo === 'sinergismo' && x.risco !== 'baixo') x.risco = 'baixo'; if (x.tipo === 'nenhum' && x.risco === 'alto') x.tipo = 'fisico_quimica'; });   // sinergismo não é risco; risco alto sem tipo = incompatibilidade
  var grupos = [], gv = {}; (Array.isArray(d.grupos) ? d.grupos : []).forEach(function(g){ g = g || {}; var n = nome(g.produto), t = S(g.grupo).slice(0, 80); if (n && t && !gv[n]){ gv[n] = 1; grupos.push({ produto:n, grupo:t }); } });
  var ordem = [], visto = {}; (Array.isArray(d.ordem) ? d.ordem : []).forEach(function(s){ var n = nome(s); if (n && !visto[n]){ visto[n] = 1; ordem.push(n); } });
  if (ordem.length !== nomes.length) ordem = [];   // ordem incompleta ou com nome estranho: não vale
  var rg = risco(d.risco); if (!rg) rg = pares.some(function(x){ return x.risco === 'alto'; }) ? 'alto' : pares.some(function(x){ return x.risco === 'medio'; }) ? 'medio' : 'baixo';
  var resumo = S(d.resumo).slice(0, 260); if (!resumo && !pares.length) return { erro:'a IA não deu parecer' };
  // v462: veredito da calda inteira (texto livre da IA vira uma das 3 opções; sem veredito, deriva do risco)
  var vs = S(d.veredito).toLowerCase().replace(/[ãá]/g, 'a').replace(/[õó]/g, 'o');
  var veredito = /nao|separad|reprov/.test(vs) ? 'nao_recomendada' : /cuidado|ressalva|restri|atenc/.test(vs) ? 'cuidados' : /aprov|ok|viavel|normal/.test(vs) ? 'aprovada' : (rg === 'alto' ? 'nao_recomendada' : rg === 'medio' ? 'cuidados' : 'aprovada');
  var pontos = (Array.isArray(d.pontos) ? d.pontos : []).map(function(s){ return S(s).slice(0, 160); }).filter(Boolean).slice(0, 6);
  return { parecer:{ risco:rg, veredito:veredito, resumo:resumo, pontos:pontos, jarra:S(d.jarra).slice(0, 200), pares:pares, grupos:grupos, ordem:ordem, ph:S(d.ph).slice(0, 160), avisos:(Array.isArray(d.avisos) ? d.avisos : []).map(function(s){ return S(s).slice(0, 160); }).filter(Boolean).slice(0, 4) } };
}
// ===== v463 (Code.gs h): LER A FISPQ EM PDF COM A IA → dados físico-químicos e de reatividade que pesam na mistura de tanque =====
// payload __fispqIa: { produto, b64 (PDF escolhido no aparelho) | url (link do Drive já anexado na ficha), nome }.
// Devolve { fispq:{ph, phNum, densidade, solubilidade, viscosidade, pontoFulgor, inflamavel, corrosivo, oxidante, estado,
// composicao:[{nome, conc, funcao}], solventes:[], incompativeis:[], reacoes, armazenamento, obsMistura}, resumo }.
// Nada é gravado na planilha: o app guarda em `fq` na ficha da bula (aba BULAS APP, coluna JSON).
function fispqIa_(p){
  var key = iaChave_(); if (!key) return { erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script' };
  var produto = S(p && p.produto); if (!produto) return { erro:'produto não informado' };
  var blob = null, imgs = _iaImagens_(p); if (imgs.erro) return imgs; var fotos = imgs.blocos;   // v470: fotos da ficha
  if (fotos.length){ }
  else if (p.b64){ try { blob = Utilities.newBlob(Utilities.base64Decode(S(p.b64)), 'application/pdf', S(p.nome) || 'fispq.pdf'); } catch (e) { return { erro:'PDF ilegível' }; } }
  else if (p.url){ var m = String(p.url).match(/[-\w]{25,}/); if (!m) return { erro:'o link da FISPQ precisa ser do Drive (anexe o PDF primeiro)' };
    try { blob = DriveApp.getFileById(m[0]).getBlob(); } catch (e) { return { erro:'não consegui abrir o PDF no Drive: ' + e }; } }
  else return { erro:'mande o PDF da FISPQ (arquivo), o link dela no Drive ou fotos da ficha' };
  var b64 = '';
  if (!fotos.length){ var bytes = blob.getBytes(); if (bytes.length > 20 * 1024 * 1024) return { erro:'PDF grande demais (máximo 20 MB)' };
    if (!(bytes.length > 4 && bytes[0] === 37 && bytes[1] === 80)) return { erro:'o arquivo não é um PDF' };
    b64 = Utilities.base64Encode(bytes); }
  var system = 'Você lê a FISPQ / FDS (Ficha de Informações de Segurança de Produtos Químicos, ABNT NBR 14725 / GHS) de um produto agrícola, em PDF, para o sistema de mistura de tanque de uma fazenda. Extraia só o que pesa na compatibilidade da calda: seção 3 (composição), seção 9 (propriedades físico-químicas), seção 10 (estabilidade e reatividade), seção 7 (manuseio e armazenamento) e seção 2 (perigos). ' +
    'Responda SOMENTE com JSON válido e compacto, sem markdown. Se um campo não existir, deixe vazio, 0, false ou lista vazia. Formato: ' +
    '{"estado":"líquido|sólido|pó|gel|outro","ph":"pH como está na ficha, com a condição (ex.: 4,5 a 5,5 em solução 1%)","ph_num":0,"densidade":"ex.: 1,12 g/mL a 20 °C","solubilidade":"solubilidade em água como na ficha","viscosidade":"","ponto_fulgor":"ex.: 62 °C ou não inflamável","inflamavel":false,"corrosivo":false,"oxidante":false,' +
    '"composicao":[{"nome":"","conc":"","funcao":"ingrediente ativo|solvente|tensoativo|outro"}],"solventes":["solventes presentes, ex.: xileno, nafta aromática, água"],"incompativeis":["materiais incompatíveis da seção 10, um por item, ex.: agentes oxidantes fortes"],"reacoes":"reações perigosas e condições a evitar, até 200 caracteres","armazenamento":"incompatibilidades de armazenamento, até 120 caracteres","obs_mistura":"qualquer frase da ficha sobre mistura, compatibilidade ou pH da calda, até 200 caracteres"}. ' +
    'ph_num = valor médio numérico do pH (0 se não houver). Não invente: copie o que está na ficha.';
  var doc = fotos.length ? null : { type:'document', source:{ type:'base64', media_type:'application/pdf', data:b64 } }, pergunta = 'Extraia os dados desta FISPQ.' + (fotos.length ? ' São ' + fotos.length + ' foto(s) das páginas da ficha.' : '') + ' O produto no sistema chama-se "' + produto.replace(/"/g, '') + '".';
  var payload = { model:IA_MODELO, max_tokens:2500, system:system, messages:[{ role:'user', content:(fotos.length ? fotos : [doc]).concat([{ type:'text', text:pergunta }]) }] };
  var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
  catch (e) { return { erro:'IA sem resposta: ' + e }; }
  var code = resp.getResponseCode(), body = resp.getContentText();
  if (code !== 200){ var em = ''; try { em = JSON.parse(body).error.message; } catch (e2) {} return { erro:'IA recusou (HTTP ' + code + '): ' + (em || body).slice(0, 200) }; }
  var j; try { j = JSON.parse(body); } catch (e3) { return { erro:'IA respondeu fora do formato' }; }
  var texto = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim(); texto = texto.slice(texto.indexOf('{'));
  var d; try { d = JSON.parse(texto.slice(0, texto.lastIndexOf('}') + 1)); } catch (e4) { d = _jsonRepara_(texto); }
  if (!d) return { erro:'IA respondeu fora do formato' };
  return _fispqIaSaneia_(d);
}
// só aceita o que faz sentido: textos curtos, listas até 12 itens, pH numérico entre 0 e 14
function _fispqIaSaneia_(d){ d = d && typeof d === 'object' ? d : {};
  var lista = function(a, n){ return (Array.isArray(a) ? a : []).map(function(x){ return S(typeof x === 'string' ? x : (x && x.nome) || '').slice(0, 80); }).filter(Boolean).slice(0, n || 12); };
  var bool = function(v){ return v === true || /^(true|sim|yes|1)$/i.test(S(v)); };
  var phNum = _numIa_(S(d.ph_num).replace(/[^\d.,]/g, '')); if (!(phNum > 0 && phNum <= 14)){ var mm = S(d.ph).replace(/\d+(?:[.,]\d+)?\s*%/g, '').match(/\d+(?:[.,]\d+)?/g); phNum = 0; if (mm && mm.length){ var vals = mm.slice(0, 2).map(function(x){ return +String(x).replace(',', '.'); }).filter(function(x){ return x > 0 && x <= 14; }); if (vals.length) phNum = Math.round((vals.reduce(function(a, b){ return a + b; }, 0) / vals.length) * 10) / 10; } }
  var comp = (Array.isArray(d.composicao) ? d.composicao : []).map(function(x){ x = x || {}; return { nome:S(x.nome).slice(0, 80), conc:S(x.conc).slice(0, 30), funcao:S(x.funcao).slice(0, 30) }; }).filter(function(x){ return x.nome; }).slice(0, 12);
  var fq = { estado:S(d.estado).slice(0, 20), ph:S(d.ph).slice(0, 80), phNum:phNum, densidade:S(d.densidade).slice(0, 60), solubilidade:S(d.solubilidade).slice(0, 120), viscosidade:S(d.viscosidade).slice(0, 60), pontoFulgor:S(d.ponto_fulgor).slice(0, 60),
    inflamavel:bool(d.inflamavel), corrosivo:bool(d.corrosivo), oxidante:bool(d.oxidante), composicao:comp, solventes:lista(d.solventes, 10), incompativeis:lista(d.incompativeis, 12), reacoes:S(d.reacoes).slice(0, 220), armazenamento:S(d.armazenamento).slice(0, 140), obsMistura:S(d.obs_mistura).slice(0, 220) };
  var tem = fq.ph || fq.densidade || fq.solubilidade || fq.incompativeis.length || fq.solventes.length || comp.length || fq.reacoes;
  if (!tem) return { erro:'a IA não encontrou dados de FISPQ no PDF (é mesmo uma FISPQ?)' };
  var resumo = [fq.ph ? 'pH ' + fq.ph : '', fq.solubilidade ? 'solubilidade: ' + fq.solubilidade.slice(0, 40) : '', fq.incompativeis.length ? fq.incompativeis.length + ' incompatível(is)' : '', fq.solventes.length ? 'solventes: ' + fq.solventes.slice(0, 3).join(', ') : ''].filter(Boolean).join(' · ');
  return { fispq:fq, resumo:resumo };
}
// baixa um PDF (bula / FISPQ) de um LINK da web e guarda na pasta "Bulas" — o navegador do app não consegue
// baixar de outros sites (CORS); a planilha consegue. Só aceita PDF de verdade (começa com "%PDF") até 15 MB.
function bulaBaixar_(b){
  var url = S(b && b.url).trim(); if (!/^https?:\/\//i.test(url)) return { erro:'cole um link que comece com http:// ou https://' };
  // v495 (o): sites de fabricante costumam barrar o robô do Google (403) ou entregar uma página HTML que só aponta para o PDF —
  // tenta como navegador, e se vier HTML procura o primeiro link .pdf dentro dela
  var HDR = { 'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept':'application/pdf,text/html;q=0.9,*/*;q=0.8', 'Accept-Language':'pt-BR,pt;q=0.9' };
  function pega_(u){ try { return UrlFetchApp.fetch(u, { muteHttpExceptions:true, followRedirects:true, headers:HDR, validateHttpsCertificates:true }); } catch (e) { return { erro:'não consegui abrir o link: ' + String(e && e.message || e).slice(0, 120) }; } }
  function ehPdf_(by){ return by.length > 4 && by[0] === 37 && by[1] === 80 && by[2] === 68 && by[3] === 70; }   // "%PDF"
  var resp = pega_(url); if (resp.erro) return resp;
  var code = resp.getResponseCode();
  if (code !== 200) return { erro:'o site respondeu ' + code + (code === 403 || code === 401 ? ' (bloqueou o acesso automático)' : code === 404 ? ' (link não existe mais)' : '') + ' — abra o link no navegador, salve o PDF e anexe pelo botão "Anexar PDF"' };
  var blob = resp.getBlob(), bytes = blob.getBytes();
  if (!ehPdf_(bytes)) {
    var html = ''; try { html = resp.getContentText(); } catch (e) {}
    var m = html && html.match(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/i);
    if (m) { var u2 = m[1].replace(/&amp;/g, '&'); if (/^\/\//.test(u2)) u2 = 'https:' + u2; else if (/^\//.test(u2)) u2 = url.replace(/^(https?:\/\/[^\/]+).*$/, '$1') + u2; else if (!/^https?:/i.test(u2)) u2 = url.replace(/[^\/]*$/, '') + u2;
      var r2 = pega_(u2); if (!r2.erro && r2.getResponseCode() === 200) { var b2 = r2.getBlob().getBytes(); if (ehPdf_(b2)) { blob = r2.getBlob(); bytes = b2; url = u2; } } }
    if (!ehPdf_(bytes)) return { erro:'o link abre uma página, não o PDF — abra-o no navegador, clique no PDF e copie o endereço que termina em .pdf (ou salve e use "Anexar PDF")' };
  }
  if (bytes.length > 15 * 1024 * 1024) return { erro:'PDF grande demais (máximo 15 MB)' };
  var nome = S(b.nome).trim() || decodeURIComponent(url.split('?')[0].split('#')[0].split('/').pop() || '') || 'bula.pdf';
  nome = nome.replace(/[\\/:*?"<>|]+/g, '_'); if (!/\.pdf$/i.test(nome)) nome += '.pdf';
  blob.setName(nome); blob.setContentType('application/pdf');
  var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
  var file = _pasta(base, 'Bulas').createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { url:file.getUrl(), id:file.getId(), nome:nome, kb:Math.round(bytes.length / 1024) };
}
// ---- MISTURAS: toda recomendação de aplicação aprovada + avaliação de eficácia (Eficaz / Parcial / Não eficaz) ----
function writeMisturasApp(map){
  var NOTA = { eficaz:'Eficaz', parcial:'Parcial', ineficaz:'Não eficaz' };
  return writeMapAppLeg_(MIST_SHEET, map, ['DATA','TALHÃO','CULTURA','ESTÁDIO','ALVO','PRODUTOS (DOSE/HA)','CALDA (L/ha)','CONDIÇÕES','MÁQUINA','OPERADOR','EFICÁCIA','AVALIADA EM','DIAS APÓS','OBS. AVALIAÇÃO','FOTOS','QUEM AVALIOU','REGISTRO'], function(r){
    var prods = (r.itens || []).map(function(it){ return S(it.produto) + ' ' + (+it.dose || 0) + ' ' + S(it.un) + '/ha'; }).join(' + ');
    var a = r.aval || {}, fotos = (a.fotos || []).map(function(f){ return S(f && f.url); }).filter(String).join(' ');
    return [T_(r.data), T_(r.talhaoNome||r.talhao), T_(r.cultura), T_(r.estadio), T_(r.alvo), T_(prods), +r.calda||'', T_(r.cond), T_(r.maquina), T_(r.operador),
      a.nota ? (NOTA[a.nota] || S(a.nota)) : 'A avaliar', T_(a.data), a.dias!=null&&a.dias!=='' ? +a.dias : '', T_(a.obs), T_(fotos), T_(a.quem), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- ESTIMATIVA DE PRODUTIVIDADE (plantas amostradas: nós/vagens/grãos ou espiga) ----
function writeProdutividadeApp(map){
  return writeMapAppLeg_(PROD_SHEET, map, ['DATA','TALHÃO','ATIVIDADE','ESTÁDIO','AMOSTRAGEM','PMS (g)','FATOR CORREÇÃO (%)','PL/HA ESTABELECIDAS','PL/HA PRODUTIVAS','GRÃOS/PLANTA','PLANTAS','SC/HA','QUEM','REGISTRO'], function(r){
    return [T_(r.data), T_(r.talhaoNome||r.talhao), T_(r.ativ), T_(r.estadio), r.amostragem==='espiga' ? 'Espiga' : 'Planta', +r.pms||'', r.fator!=null?+r.fator:'',
      +r.estab||'', +r.produtivas||'', r.graosPl!=null?+r.graosPl:'', (r.plantas||[]).length, r.scHa!=null?+r.scHa:'', T_(r.quem), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- CONTAGEM DE STAND (linhas, dominadas/duplas/ausentes, distâncias na trena) ----
function writeStandApp(map){
  return writeMapAppLeg_(STAND_SHEET, map, ['DATA','TALHÃO','ATIVIDADE','DENSIDADE (pl/ha)','PLANTAS/M','CV (%)','% DA META','RESULTADO','SITUAÇÃO'], function(r){
    return [T_(r.data), T_(r.talhaoNome||r.talhao), T_(r.ativ||r.cultura), +r.pop||'', r.plm!=null?+r.plm:'', r.cv!=null?+r.cv:'',
      r.pctMeta!=null?+r.pctMeta:'', T_(r.resumo), r.del ? 'EXCLUÍDA' : '']; });
}
// ---- Módulo Tarefas: equipe + tarefas (sincroniza entre aparelhos) ----
var EQUIPE_SHEET = 'EQUIPE APP', TAREFAS_SHEET_APP = 'TAREFAS APP';
// fuso horário: o DA PLANILHA (Arquivo → Configurações), não o do projeto do script — senão 10/03 podia virar 09/03
var _TZ_ = null;
function tz_(){ if (!_TZ_){ try { _TZ_ = ss().getSpreadsheetTimeZone(); } catch (e) {} if (!_TZ_) _TZ_ = Session.getScriptTimeZone(); } return _TZ_; }
function _fmtISO(v){ if (v instanceof Date){ return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd'); } return S(v).slice(0,10); }
// EQUIPE APP: ID · NOME · FUNCAO · ATUALIZADO · DEL   |   TAREFAS APP: … · OPKEY · ATUALIZADO · DEL
// ATUALIZADO (_u) e DEL (lápide 'X') permitem o MERGE por registro entre aparelhos (o app manda merge:1 + excl).
function readTarefasApp(){
  var b = ss(), out = { funcionarios:[], tarefas:[] };
  var se = b.getSheetByName(EQUIPE_SHEET);
  if (se){ var l1 = se.getLastRow(); if (l1 >= 2){ var v1 = se.getRange(2,1,l1-1,5).getValues();
    for (var i=0;i<v1.length;i++){ var r=v1[i]; if(!S(r[0])) continue; var f = { id:S(r[0]), nome:S(r[1]), funcao:S(r[2]) }; if (N(r[3])) f._u = N(r[3]); if (S(r[4])) f.del = true; out.funcionarios.push(f); } } }
  var st = b.getSheetByName(TAREFAS_SHEET_APP);
  if (st){ var l2 = st.getLastRow(); if (l2 >= 2){ var v2 = st.getRange(2,1,l2-1,11).getValues();
    for (var j=0;j<v2.length;j++){ var t=v2[j]; if(!S(t[0])) continue;
      var o = { id:S(t[0]), titulo:S(t[1]), talhaoId:S(t[2]), funcionarioId:S(t[3]), inicio:_fmtISO(t[4]), dias:N(t[5])||1, status:S(t[6])||'afazer', obs:S(t[7]), opKey:S(t[8]) };
      if (N(t[9])) o._u = N(t[9]); if (S(t[10])) o.del = true; out.tarefas.push(o); } } }
  return out;
}
function writeTarefasApp(obj){
  obj = obj || {}; var eq = obj.funcionarios || [], tf = obj.tarefas || [], b = ss();
  if (obj.merge){   // app novo: mescla por id/_u com o que já está na planilha; exclusões viram lápides (DEL) com a hora
    var cur = readTarefasApp(), mapa = function(l){ var m = {}; l.forEach(function(x){ if (x && x.id) m[x.id] = x; }); return m; };
    var mf = mapa(cur.funcionarios), mt = mapa(cur.tarefas);
    var junta = function(m, inc, excl){
      (inc || []).forEach(function(x){ if (!x || !x.id) return; var iu = +x._u || 0, ex = m[x.id], lu = ex ? (+ex._u || 0) : 0; if (!ex || iu >= lu) m[x.id] = x; });
      var e = excl || {}; Object.keys(e).forEach(function(id){ var du = +e[id] || 1, ex = m[id], lu = ex ? (+ex._u || 0) : 0; if (!ex || du >= lu) m[id] = { id:id, del:true, _u:du }; }); };
    junta(mf, eq, obj.excl && obj.excl.f); junta(mt, tf, obj.excl && obj.excl.t);
    eq = Object.keys(mf).map(function(k){ return mf[k]; }); tf = Object.keys(mt).map(function(k){ return mt[k]; });
  }
  var se = b.getSheetByName(EQUIPE_SHEET) || b.insertSheet(EQUIPE_SHEET);
  var er = [['ID','NOME','FUNCAO','ATUALIZADO','DEL']];
  eq.forEach(function(f){ er.push([T_(f.id), T_(f.nome), T_(f.funcao), +f._u || '', f.del ? 'X' : '']); });
  regrava_(se, er, 5); try { se.setFrozenRows(1); } catch(e){}
  var st = b.getSheetByName(TAREFAS_SHEET_APP) || b.insertSheet(TAREFAS_SHEET_APP);
  var tr = [['ID','TITULO','TALHAO','RESPONSAVEL_ID','INICIO','DIAS','STATUS','OBS','OPKEY','ATUALIZADO','DEL']];
  tf.forEach(function(t){ tr.push([T_(t.id), T_(t.titulo), T_(t.talhaoId), T_(t.funcionarioId), S(t.inicio), N(t.dias)||1, T_(t.status), T_(t.obs), T_(t.opKey), +t._u || '', t.del ? 'X' : '']); });
  if (tf.length) fmt_(st.getRange(2,5,tf.length,1), '@');   // coluna INICIO como texto (não vira data)
  regrava_(st, tr, 11); try { st.setFrozenRows(1); } catch(e){}
  return { rows: eq.length + tf.length };
}

/* --------- RETORNOS DE APLICAÇÃO (baixa do operador pela página retorno.html) ---------
   O operador abre o link do WhatsApp, dosa no tanque e informa o volume TOTAL usado de
   cada produto. Isso cai aqui via doPost ({__retorno:{...}}) e vira 1 linha por produto
   na aba "RETORNOS APP". O app puxa esses retornos, preenche o "Utilizado" da recomendação
   (casando pelo id) e o Adm aprova para o histórico. */
var RETORNOS_SHEET = 'RETORNOS APP';
var MOV_SHEET = 'MOVIMENTAÇÃO ESTOQUE';   // razão de estoque: entradas (módulo futuro) e saídas (recomendações)
// registra 1 linha no razão de estoque (cria a aba se faltar). "when" opcional (data do movimento)
// v272: o razão também guarda o VALOR (custo real da nota na entrada; custo médio na saída). Planilha antiga
// (7 colunas) ganha as duas colunas no fim, achadas PELO CABEÇALHO — pode reordenar sem quebrar.
var MOV_COLS = ['DATA/HORA','TIPO','PRODUTO','UN','QTD','ORIGEM','OBS','VALOR UNIT','VALOR TOTAL','LOCAL'];   // v360: LOCAL = estoque da fazenda (FA / FE)
// ===== v360: DOIS ESTOQUES — um por fazenda (FA = Água Viva, FE = Espora), no mesmo razão, pela coluna LOCAL =====
// Linha sem LOCAL (razão antigo) conta como o estoque padrão. O estoque inicial do PORTIFÓLIO é da Água Viva (app).
var ESTOQUE_PADRAO_ = 'FA', ESTOQUES_ = { FA:1, FE:1 };
function _localNorm_(v){ v = S(v).toUpperCase(); return ESTOQUES_[v] ? v : ''; }
// coluna (1-based) ESTOQUE na ÁREA PLANTIO; cria no fim quando falta (criar=true); 0 quando não existe e não deve criar
function areaPlantioColEstoque_(A, criar){
  var lc = Math.max(1, A.getLastColumn()), hd = A.getRange(1, 1, 1, lc).getValues()[0];
  for (var c = 0; c < hd.length; c++) if (S(hd[c]).toUpperCase() === 'ESTOQUE') return c + 1;
  if (!criar) return 0;
  var col = Math.max(lc, 11) + 1;   // depois de CUSTO R$/ha (J) e CUSTO TOTAL (K)
  if (A.getMaxColumns() < col) A.insertColumnsAfter(A.getMaxColumns(), col - A.getMaxColumns());
  A.getRange(1, col).setValue('ESTOQUE'); return col;
}
function movSheet_(){
  var s = ss().getSheetByName(MOV_SHEET);
  if (!s){ s = ss().insertSheet(MOV_SHEET); s.appendRow(MOV_COLS); s.setFrozenRows(1); return s; }
  var lc = Math.max(7, s.getLastColumn()), hd = s.getRange(1, 1, 1, lc).getValues()[0], falta = [];
  for (var i = 7; i < MOV_COLS.length; i++){ var tem = false;
    for (var c = 0; c < hd.length; c++) if (S(hd[c]).toUpperCase() === MOV_COLS[i]) tem = true;
    if (!tem) falta.push(MOV_COLS[i]); }
  if (falta.length){ if (s.getMaxColumns() < lc + falta.length) s.insertColumnsAfter(s.getMaxColumns(), lc + falta.length - s.getMaxColumns());
    s.getRange(1, lc + 1, 1, falta.length).setValues([falta]); }
  return s;
}
// posição (0-based) das colunas de valor no razão
function movLayout_(){ var s = movSheet_(), lc = Math.max(7, s.getLastColumn()), hd = s.getRange(1, 1, 1, lc).getValues()[0], ix = {};
  for (var c = 0; c < hd.length; c++){ var h = S(hd[c]).toUpperCase(); if (h && !(h in ix)) ix[h] = c; }
  return { s:s, n:lc, unit:ix['VALOR UNIT'], total:ix['VALOR TOTAL'], local:ix['LOCAL'] }; }
function logMovimentacao(tipo, produto, un, qtd, origem, obs, when){
  movAppendRows_([[when || new Date(), S(tipo), T_(produto), T_(un), N(qtd), T_(origem), T_(obs)]]);
}
// grava VÁRIAS linhas no razão de uma vez (1 escrita em vez de 1 por linha — bem mais rápido).
// Cada linha: 7 colunas fixas + opcional [7] = valor unitário, [8] = valor total e [9] = LOCAL (FA/FE, v360) — vão para as colunas achadas pelo cabeçalho.
function movAppendRows_(rows){
  if (!rows.length) return 0;
  var L = movLayout_(), s = L.s, n = L.n, last = s.getLastRow(), falta = last + rows.length - s.getMaxRows();
  if (falta > 0) s.insertRowsAfter(s.getMaxRows(), falta);
  var out = rows.map(function(r){ var o = []; for (var i = 0; i < n; i++) o.push(i < 7 && r[i] !== undefined ? r[i] : '');
    if (L.unit != null && r[7] != null && r[7] !== '') o[L.unit] = r[7];
    if (L.total != null && r[8] != null && r[8] !== '') o[L.total] = r[8];
    if (L.local != null && r[9] != null && r[9] !== '') o[L.local] = r[9];
    return o; });
  s.getRange(last + 1, 1, rows.length, n).setValues(out);
  return rows.length;
}
function _vt_(pu, q){ pu = N(pu); q = N(q); return pu > 0 ? [Math.round(pu * 1e4) / 1e4, Math.round(pu * q * 100) / 100] : ['', '']; }
// apaga do razão as linhas de VÁRIOS ids [#id] numa passada (linhas seguidas saem juntas)
function movDeleteBySources_(ids){
  var s = ss().getSheetByName(MOV_SHEET); if (!s || !ids.length) return;
  var last = s.getLastRow(); if (last < 2) return;
  var set = {}; ids.forEach(function(id){ set[S(id)] = 1; });
  var org = s.getRange(2, 6, last - 1, 1).getValues(), fim = -1;
  for (var i = org.length - 1; i >= -1; i--){
    var mt = i >= 0 ? S(org[i][0]).match(/\[#([^\]]+)\]/) : null, del = !!(mt && set[mt[1]]);
    if (del && fim < 0) fim = i;
    if (!del && fim >= 0){ s.deleteRows(i + 3, fim - i); fim = -1; }   // bloco i+1..fim (0-based) = linhas i+3..fim+2
  }
}
// soma ENTRADA e SAÍDA por produto no razão (fonte COMPARTILHADA entre aparelhos: todo
// aparelho puxa isto e vê o mesmo saldo, não importa quem registrou a compra/aprovou a recom).
// v360: devolve também porLocal = { FA:{entradas, saidas}, FE:{…} } (linha sem LOCAL = estoque padrão). entradas/saidas continuam o total (unificado).
function readMovimentacao(){
  var s = ss().getSheetByName(MOV_SHEET), ent = {}, sai = {}, nfe = {}, devol = [], porLocal = {};
  for (var k in ESTOQUES_) porLocal[k] = { entradas:{}, saidas:{} };
  var vazio = { entradas:ent, saidas:sai, nfe:nfe, devol:devol, porLocal:porLocal, padrao:ESTOQUE_PADRAO_ };
  if (!s) return vazio;
  var last = s.getLastRow(); if (last < 2) return vazio;
  var lc = Math.max(7, s.getLastColumn()), hd = s.getRange(1, 1, 1, lc).getValues()[0], ixLoc = -1, ixVu = -1, bio = [];
  for (var c = 0; c < hd.length; c++){ var hh = S(hd[c]).toUpperCase(); if (hh === 'LOCAL') ixLoc = c; else if (hh === 'VALOR UNIT') ixVu = c; }
  var v = s.getRange(2, 1, last - 1, lc).getValues();   // DATA/HORA, TIPO, PRODUTO, UN, QTD, ORIGEM, OBS (… VALOR UNIT, VALOR TOTAL, LOCAL)
  for (var i = 0; i < v.length; i++){
    var tipo = S(v[i][1]).toUpperCase(), prod = S(v[i][2]), qtd = N(v[i][4]), org = S(v[i][5]), loc = (ixLoc >= 0 && _localNorm_(v[i][ixLoc])) || ESTOQUE_PADRAO_;
    // NF-e que já deu entrada: etiqueta [#chave de 44 dígitos] no ORIGEM (o app bloqueia importar de novo)
    var mk = org.match(/\[#(\d{44})\]/), dia = (v[i][0] instanceof Date) ? Utilities.formatDate(v[i][0], tz_(), 'yyyy-MM-dd') : S(v[i][0]).slice(0,10);
    if (mk && tipo.indexOf('ENTRADA') === 0 && !nfe[mk[1]]) nfe[mk[1]] = dia;
    if (!prod || !qtd) continue;
    if (/^BioF[áa]brica/i.test(org)) bio.push({ id:((org.match(/\[#([^\]]+)\]/) || [])[1] || ''), data:dia, tipo:tipo.indexOf('ENTRADA') === 0 ? 'E' : 'S', produto:prod, un:S(v[i][3]), qtd:qtd, origem:org.replace(/\s*\[#[^\]]+\]/, ''), obs:S(v[i][6]), local:loc, vu:ixVu >= 0 ? N(v[i][ixVu]) : 0 });   // v364: lançamentos da BioFábrica (o app mostra no extrato e usa no custo médio — v365)
    if (tipo.indexOf('TRANSF') === 0){ var tk = /ENTRADA/.test(tipo) ? 'entradas' : 'saidas'; porLocal[loc][tk][prod] = (porLocal[loc][tk][prod] || 0) + qtd; continue; }   // v361: transferência só mexe no saldo por fazenda (o total não muda)
    if (tipo.indexOf('ENTRADA') === 0){ ent[prod] = (ent[prod] || 0) + qtd; porLocal[loc].entradas[prod] = (porLocal[loc].entradas[prod] || 0) + qtd; }
    else if (tipo.indexOf('SA') === 0){ sai[prod] = (sai[prod] || 0) + qtd; porLocal[loc].saidas[prod] = (porLocal[loc].saidas[prod] || 0) + qtd;   // SAÍDA / SAIDA
      if (mk && /^Devolu/i.test(org)){ var mn = org.match(/NF-e (\S+)/), mf = org.match(/NF-e \S+ · ([^\[]*)\[/);   // v316: devolução ao fornecedor (NF-e de troca/entrada)
        devol.push({ chave:mk[1], data:dia, produto:prod, un:S(v[i][3]), qtd:qtd, nNF:mn ? mn[1] : '', forn:mf ? S(mf[1]) : '', origem:org.replace(/\s*\[#[^\]]+\]/, ''), local:loc }); } }
  }
  return { entradas:ent, saidas:sai, nfe:nfe, devol:devol, porLocal:porLocal, padrao:ESTOQUE_PADRAO_, bio:bio };
}
// ===== v364: PONTE BioFábrica — estoque de BIOLÓGICOS pela MESMA URL /exec do Planejamento (nada do app muda) =====
// GET  …/exec?acao=biofabrica&token=…  → { ok, biologicos:[{nome, unidade, saldo, saldoFA, saldoFE}], ts }
// POST { fn:'getEstoque', token }  ou  { fn:'movimentar', token, mov:{ id, tipo:'ENTRADA'|'SAÍDA', produto, qtd, un, data, origem, obs, local:'FA'|'FE', custo } }
//      → { ok, data:{ id, tipo, produto, qtd, local, saldo, saldoFA, saldoFE }, aviso? }  (formato do script que a BioFábrica sugeriu)
// Só produtos da classe BIOLÓGICOS do portfólio. Grava no razão com ORIGEM "BioFábrica · …" + etiqueta [#bio:id] (reenviar substitui),
// LOCAL (sem local = estoque padrão) e VALOR quando a BioFábrica mandar o custo. Token próprio: propriedade do script BIOFABRICA_TOKEN
// (criada sozinha na 1ª chamada — copie em Configurações do projeto → Propriedades do script). Não usa login nem o token da NF-e.
function bioTokenOk_(t){ t = S(t); return !!t && t === _prop_('BIOFABRICA_TOKEN'); }
function bioProdutos_(todas){ var D = {}; try { D = baseRapida_() || {}; } catch (e) { D = {}; } var out = {};   // v431: só a base (antes: pacote inteiro dentro da trava)   // todas=true: portfólio inteiro (ingredientes de um lote — v365)
  (D.produtos || []).forEach(function(p){ var n = S(p.produto), b = /^BIOL/i.test(S(p.classe)); if (!n || (!todas && !b)) return;
    out[n.toUpperCase()] = { nome:n, un:S(p.un), estoque:N(p.estoque), preco:N(p.preco), custoIni:N(p.custoIni), bio:b }; });
  return out; }
// ===== v365: LOTE da BioFábrica com custo — preço do acabado = (inóculo + meio de cultura + outros) ÷ volume final =====
// POST { fn:'lote', token, lote:{ id, data, local, produto, volume, ingredientes:[{produto, qtd, custo?}], outros:[{nome, valor}], obs } }
// Ingrediente do portfólio (qualquer classe): baixa no razão ao custo médio do Planejamento (ou ao custo informado). Fora do portfólio:
// só entra no custo e PRECISA vir com custo. Sem preço em algum ingrediente → o lote é RECUSADO (o preço nunca sai incompleto).
// Todas as linhas do lote levam a mesma etiqueta [#bio:id]: reenviar substitui o lote inteiro.
function _bioDia_(x){ if (x instanceof Date) return Utilities.formatDate(x, tz_(), 'yyyy-MM-dd'); var s = S(x), m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : s.slice(0, 10); }
function _bioN_(x){ x = Math.round(N(x) * 100) / 100; var s = String(x).split('.'); return s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (s[1] ? ',' + s[1] : ''); }
function bioRazaoLinhas_(){ var s = ss().getSheetByName(MOV_SHEET), out = {}; if (!s) return out; var last = s.getLastRow(); if (last < 2) return out;
  var lc = Math.max(9, s.getLastColumn()), hd = s.getRange(1, 1, 1, lc).getValues()[0], ixVu = -1;
  for (var c = 0; c < hd.length; c++) if (S(hd[c]).toUpperCase() === 'VALOR UNIT') ixVu = c;
  var v = s.getRange(2, 1, last - 1, lc).getValues();
  for (var i = 0; i < v.length; i++){ var tipo = S(v[i][1]).toUpperCase(), prod = S(v[i][2]), qtd = N(v[i][4]); if (!prod || !qtd) continue;
    var t = tipo.indexOf('ENTRADA') === 0 ? 'E' : /^SA[IÍ]DA/.test(tipo) ? 'S' : ''; if (!t) continue;   // TRANSF. não mexe no custo médio
    (out[prod] || (out[prod] = [])).push({ t:t, d:_bioDia_(v[i][0]), qtd:qtd, vu:ixVu >= 0 ? N(v[i][ixVu]) : 0, un:S(v[i][3]) }); }
  return out; }
// mesma conta do app (custoMedioCalc): estoque inicial × (custo inicial digitado, senão última nota, senão preço de referência); entradas somam ao valor da nota; saídas saem ao custo médio da data
function bioCustoMedio_(p, lines){ var L = (lines || []).slice().sort(function(a, b){ return (a.d || '9999').localeCompare(b.d || '9999') || (a.t === 'E' ? 0 : 1) - (b.t === 'E' ? 0 : 1); });
  var notas = L.filter(function(e){ return e.t === 'E' && e.vu > 0; }), ult = notas.length ? notas[notas.length - 1] : null;
  var ini = p.estoque, puIni = p.custoIni > 0 ? p.custoIni : ult ? ult.vu : p.preco, sq = ini, sv = ini * puIni, cm = puIni;
  L.forEach(function(e){ if (e.t === 'E'){ var pu = e.vu > 0 ? e.vu : p.preco; sv += e.qtd * pu; sq += e.qtd; cm = sq > 0 ? sv / sq : pu; } else { sq -= e.qtd; sv -= e.qtd * cm; if (sq <= 1e-9) sv = 0; } });
  return cm > 0 ? Math.round(cm * 1e4) / 1e4 : 0; }
// casa nomes ignorando espaços e maiúsculas (ex.: "SOLUFARM SH 2,5 KG" = "SOLUFARM SH 2,5kg")
function _bioKey_(s){ return S(s).toUpperCase().replace(/\s+/g, '').trim(); }
function bioLote_(L){ L = L || {}; var P = bioProdutos_(true), PN = {}; Object.keys(P).forEach(function(k){ PN[_bioKey_(P[k].nome)] = P[k]; });
  var nome = S(L.produto), p = PN[_bioKey_(nome)];
  if (!nome) return { ok:false, error:'produto acabado não informado' };
  if (!p) return { ok:false, error:'"' + nome + '" não está no portfólio do Planejamento — cadastre-o (Cadastrar insumos, classe BIOLÓGICOS) e reenvie o lote' };
  var vol = N(L.volume); if (!(vol > 0)) return { ok:false, error:'volume final inválido' };
  var ings = Array.isArray(L.ingredientes) ? L.ingredientes : []; if (!ings.length) return { ok:false, error:'lote sem ingredientes' };
  var raz = bioRazaoLinhas_(), razIx = {};   // índice do razão por nome normalizado: pega o custo médio do estoque de QUALQUER insumo com nota, mesmo fora do portfólio
  Object.keys(raz).forEach(function(rn){ var k = _bioKey_(rn); if (!razIx[k]) razIx[k] = { nome:rn, lines:[], un:'' }; razIx[k].lines = razIx[k].lines.concat(raz[rn]); if (!razIx[k].un && raz[rn][0]) razIx[k].un = raz[rn][0].un; });
  var loc = _localNorm_(L.local) || ESTOQUE_PADRAO_, lid = S(L.id) || Utilities.getUuid().slice(0, 8), id = 'bio:' + lid, un = p.un || S(L.un);
  var when = new Date(); if (/^\d{4}-\d{2}-\d{2}/.test(S(L.data))) when = new Date(S(L.data).slice(0, 10) + 'T12:00:00');
  var rows = [], comp = [], total = 0, itens = [];
  for (var i = 0; i < ings.length; i++){ var g = ings[i] || {}, gn = S(g.produto || g.nome), gq = N(g.qtd), gk = _bioKey_(gn), gp = PN[gk];
    if (!gn || !(gq > 0)) return { ok:false, error:'ingrediente ' + (i + 1) + ': nome ou quantidade inválidos' };
    // de onde vem o preço: 1) custo informado  2) custo médio do produto do portfólio  3) custo médio do insumo no estoque (razão), mesmo fora do portfólio
    var est = null, lines = null;
    if (gp){ est = gp; lines = (razIx[_bioKey_(gp.nome)] || {}).lines || []; }
    else if (razIx[gk]){ est = { nome:razIx[gk].nome, un:razIx[gk].un, estoque:0, custoIni:0, preco:0 }; lines = razIx[gk].lines; }
    var cu = N(g.custo), fonte = cu > 0 ? 'informado' : (gp ? 'planejamento' : (est ? 'estoque' : ''));
    if (!(cu > 0) && est) cu = bioCustoMedio_(est, lines);
    if (!(cu > 0)) return { ok:false, error: est ? '"' + gn + '" está no estoque mas sem preço (nenhuma nota com valor) — registre uma entrada com valor desse insumo e reenvie o lote' : '"' + gn + '" não está no estoque nem no portfólio do Planejamento — registre uma nota/entrada do insumo (ou cadastre-o) e reenvie o lote' };
    var gun = est ? (est.un || S(g.un)) : S(g.un), vt = _vt_(cu, gq); total += vt[1]; comp.push(gn + ' ' + _bioN_(gq) + ' ' + gun + ' × R$ ' + _bioN_(cu));
    itens.push({ produto:est ? est.nome : gn, qtd:gq, un:gun, custo:vt[0], valor:vt[1], fonte:fonte, estoque:!!est });
    if (est) rows.push([when, 'SAÍDA', est.nome, gun, gq, 'BioFábrica · Lote ' + lid + ' · ingrediente [#' + id + ']', ('para ' + p.nome).slice(0, 200), vt[0], vt[1], loc]); }
  (Array.isArray(L.outros) ? L.outros : []).forEach(function(o){ var v = N(o && o.valor); if (v > 0){ total += v; comp.push(S(o.nome || 'outros') + ' R$ ' + _bioN_(v)); } });
  total = Math.round(total * 100) / 100; var cuF = Math.round(total / vol * 1e4) / 1e4, vtp = _vt_(cuF, vol);
  var obs = ('(' + comp.join(' + ') + ') ÷ ' + _bioN_(vol) + ' ' + un + (S(L.obs) ? ' · ' + S(L.obs) : '')).slice(0, 400);
  rows.push([when, 'ENTRADA', p.nome, un, vol, 'BioFábrica · Lote ' + lid + ' [#' + id + ']', obs, vtp[0], vtp[1], loc]);
  movDeleteBySources_([id]); movAppendRows_(rows);
  var M = readMovimentacao(), saldo = Math.round((p.estoque + (M.entradas[p.nome] || 0) - (M.saidas[p.nome] || 0)) * 100) / 100;
  return { ok:true, data:{ id:id, produto:p.nome, un:un, volume:vol, local:loc, custoTotal:total, custoUnit:cuF, saldo:saldo, ingredientes:itens, composicao:obs } }; }
function bioSaldos_(){ var P = bioProdutos_(), M = readMovimentacao(), pl = M.porLocal || {}, out = [], r2 = function(x){ return Math.round(x * 100) / 100; };
  var e = function(k, p){ return ((pl[k] || {}).entradas || {})[p] || 0; }, s = function(k, p){ return ((pl[k] || {}).saidas || {})[p] || 0; };
  Object.keys(P).forEach(function(k){ var p = P[k], n = p.nome;
    out.push({ nome:n, unidade:p.un, saldo:r2(p.estoque + (M.entradas[n] || 0) - (M.saidas[n] || 0)), saldoFA:r2(p.estoque + e('FA', n) - s('FA', n)), saldoFE:r2(e('FE', n) - s('FE', n)) }); });
  out.sort(function(a, b){ return a.nome.localeCompare(b.nome); }); return out; }
function bioMovimentar_(m){ m = m || {}; var nome = S(m.produto); if (!nome) return { ok:false, error:'produto não informado' };
  var p = bioProdutos_()[nome.toUpperCase()]; if (!p) return { ok:false, error:'"' + nome + '" não é um produto da classe BIOLÓGICOS no portfólio do Planejamento — cadastre-o lá (Cadastrar insumos) e tente de novo' };
  var q = N(m.qtd); if (!(q > 0)) return { ok:false, error:'quantidade inválida' };
  var tipo = /^SA/i.test(S(m.tipo)) ? 'SAÍDA' : 'ENTRADA', id = 'bio:' + (S(m.id) || Utilities.getUuid()), loc = _localNorm_(m.local) || ESTOQUE_PADRAO_;
  var when = new Date(); if (/^\d{4}-\d{2}-\d{2}/.test(S(m.data))) when = new Date(S(m.data).slice(0, 10) + 'T12:00:00');
  var origem = 'BioFábrica · ' + (S(m.origem) || (tipo === 'SAÍDA' ? 'baixa' : 'beneficiado')).slice(0, 80) + ' [#' + id + ']', vt = _vt_(m.custo, q);
  movDeleteBySources_([id]);
  movAppendRows_([[when, tipo, p.nome, p.un || S(m.un), q, origem, S(m.obs).slice(0, 200), vt[0], vt[1], loc]]);
  var sal = null; bioSaldos_().some(function(x){ if (x.nome === p.nome){ sal = x; return true; } return false; });
  var r = { ok:true, data:{ id:id, tipo:tipo, produto:p.nome, qtd:q, local:loc, saldo:sal ? sal.saldo : null, saldoFA:sal ? sal.saldoFA : null, saldoFE:sal ? sal.saldoFE : null } };
  if (tipo === 'SAÍDA' && sal && (loc === 'FE' ? sal.saldoFE : sal.saldoFA) < -0.0001) r.aviso = 'o saldo de ' + p.nome + ' ficou negativo em ' + loc + ' — confira as entradas no Planejamento';
  return r; }
function bioFabricaPost_(payload){ if (!bioTokenOk_(payload.token)) return { ok:false, error:'token da BioFábrica inválido (Planejamento → Apps Script → Propriedades do script → BIOFABRICA_TOKEN)' };
  if (payload.fn === 'getEstoque') return { ok:true, data:{ biologicos:bioSaldos_() } };
  if (payload.fn === 'movimentar') return bioMovimentar_((payload.args && payload.args[0]) || payload.mov || {});
  if (payload.fn === 'lote') return bioLote_(payload.lote || (payload.args && payload.args[0]) || {});   // v365
  return { ok:false, error:'ação desconhecida: ' + S(payload.fn) }; }
// ===== v366: RENOMEAR / MESCLAR PRODUTO (só administrador) =====
// payload __renomearProduto: { de, para, apagar } → troca o nome do produto em TODAS as abas onde ele aparece, sempre o nome
// INTEIRO da célula/chave (ignora maiúsculas e espaços nas pontas), nunca um pedaço: razão MOVIMENTAÇÃO ESTOQUE (PRODUTO);
// abas KEY|JSON (REALIZADO APP, COMPRAS APP, MISTURAS APP, CONTAGENS APP, TRANSFERÊNCIAS APP, RECOM LINKS, BULAS APP,
// CATÁLOGO EXTRA) — chaves e textos iguais ao nome dentro do JSON, com _u/ATUALIZADO novos para os celulares aceitarem a
// versão da planilha; abas dos talhões (coluna PRODUTO do plano); DE-PARA NFE e NFE ITENS (PRODUTO APP); PREÇOS local
// (quando o novo não tem preço). No PORTIFÓLIO: se o novo já existe, estoque/custo inicial/em pedido do antigo passam para
// ele quando ele não tem, e a linha antiga é apagada (apagar=true, padrão) ou só zerada; se o novo NÃO existe, a linha do
// antigo é renomeada (serve para corrigir grafia). Devolve a contagem por aba. Mexe na base → o doPost limpa o cache inteiro.
function _renIgual_(v, DE){ return S(v).toUpperCase() === DE; }
function _renJson_(x, DE, para, st){
  if (typeof x === 'string'){ if (_renIgual_(x, DE)){ st.n++; return para; } return x; }
  if (Array.isArray(x)) return x.map(function(y){ return _renJson_(y, DE, para, st); });
  if (x && typeof x === 'object'){ var o = {}; Object.keys(x).forEach(function(k){ var nk = k; if (_renIgual_(k, DE)){ nk = para; st.n++; } var nv = _renJson_(x[k], DE, para, st);
      if (Object.prototype.hasOwnProperty.call(o, nk)){ var a = o[nk];   // os dois nomes na mesma baixa/contagem (em qualquer ordem): soma
        if (typeof a === 'number' && typeof nv === 'number') nv = a + nv;
        else if (a && nv && typeof a === 'object' && typeof nv === 'object' && typeof a.qtd === 'number' && typeof nv.qtd === 'number'){ nv = JSON.parse(JSON.stringify(nv)); nv.qtd = a.qtd + nv.qtd; } }
      o[nk] = nv; }); return o; }
  return x; }
// coluna inteira (1-based) de uma aba: troca as células iguais ao nome antigo; devolve quantas
function _renColuna_(s, col, r0, DE, para){ if (!s) return 0; var last = s.getLastRow(); if (last < r0) return 0;
  var rg = s.getRange(r0, col, last - r0 + 1, 1), v = rg.getValues(), n = 0;
  for (var i = 0; i < v.length; i++) if (_renIgual_(v[i][0], DE)){ v[i][0] = para; n++; }
  if (n) rg.setValues(v); return n; }
// aba KEY|JSON(|ATUALIZADO): renomeia dentro do JSON (e a KEY, quando é o nome) e carimba a versão; devolve { n, map }
function _renAba_(nome, DE, para){ var s = sh(nome), out = { n:0, map:{} }; if (!s || s.getLastRow() < 2) return out;
  var lc = Math.max(2, s.getLastColumn()), hd = s.getRange(1, 1, 1, lc).getValues()[0], cU = -1;
  for (var c = 0; c < hd.length; c++) if (S(hd[c]).toUpperCase() === 'ATUALIZADO') cU = c;
  var last = s.getLastRow(), v = s.getRange(2, 1, last - 1, 2).getValues(), agora = Date.now();
  for (var i = 0; i < v.length; i++){ var k = v[i][0], js = v[i][1]; if (k === '' || k == null) continue; var o; try { o = JSON.parse(js); } catch (e) { continue; }
    var st = { n:0 }, no = _renJson_(o, DE, para, st), novaK = _renIgual_(k, DE) ? para : null; if (!st.n && novaK == null) continue;
    if (no && typeof no === 'object' && !Array.isArray(no) && (no._u !== undefined || cU >= 0) && !/LINKS/.test(nome)) no._u = agora;
    s.getRange(i + 2, 1, 1, 2).setValues([[novaK != null ? novaK : k, JSON.stringify(no)]]);
    if (cU >= 0) s.getRange(i + 2, cU + 1).setValue(/LINKS/.test(nome) ? new Date() : agora);
    out.map[novaK != null ? novaK : S(k)] = no; out.n++; }
  return out; }
function renomearProduto_(p){
  var de = S(p && p.de), para = S(p && p.para), apagar = !(p && p.apagar === false);
  if (!de || !para) return { erro:'informe o nome antigo e o novo' };
  if (de === para) return { erro:'os dois nomes são iguais' };
  var DE = de.toUpperCase(), out = { de:de, para:para, abas:{}, total:0 }, add = function(aba, n){ if (n){ out.abas[aba] = (out.abas[aba] || 0) + n; out.total += n; } };
  // PORTIFÓLIO
  var P = sh('PORTIFÓLIO'); if (!P) return { erro:'aba PORTIFÓLIO não encontrada' };
  var nP = Math.max(1, Math.min(430, P.getMaxRows() - 3)), cv = P.getRange(4, 3, nP, 1).getValues(), rDe = 0, rPara = 0;
  for (var i = 0; i < cv.length; i++){ var nm = S(cv[i][0]); if (!nm) continue; if (!rPara && nm === para) rPara = 4 + i; else if (!rDe && nm.toUpperCase() === DE) rDe = 4 + i; }
  if (!rPara && !rDe) return { erro:'nem "' + de + '" nem "' + para + '" estão no portfólio — confira os nomes' };
  if (!rPara){ P.getRange(rDe, 3).setValue(para); add('PORTIFÓLIO (linha renomeada)', 1); rPara = rDe; rDe = 0; }   // só corrigir a grafia
  else if (rDe){ var cols = [20, pedidoColOf(P), custoIniColOf(P)], mov = 0;   // T = ESTOQUE · EM PEDIDO · CUSTO INICIAL
    cols.forEach(function(c){ var a = N(P.getRange(rDe, c).getValue()), b = N(P.getRange(rPara, c).getValue()); if (a > 0 && !(b > 0)){ P.getRange(rPara, c).setValue(a); mov++; } });
    if (mov) add('PORTIFÓLIO (estoque/custo passados ao novo)', mov);
    cols.forEach(function(c){ P.getRange(rDe, c).clearContent(); });
    if (apagar){ P.getRange(rDe, 1, 1, 6).clearContent(); add('PORTIFÓLIO (linha antiga apagada)', 1); } else add('PORTIFÓLIO (linha antiga zerada)', 1); }
  // razão de estoque
  add(MOV_SHEET, _renColuna_(sh(MOV_SHEET), 3, 2, DE, para));
  // abas KEY|JSON
  [REALIZADO_SHEET_APP, 'COMPRAS APP', MIST_SHEET, CONTAGEM_SHEET, TRANSF_SHEET, MOVAV_SHEET, RECOM_APP_SHEET, SAFRA_FECHO_SHEET, BENS_SHEET, RECLINK_SHEET, BULAS_SHEET, CATEXTRA_SHEET].forEach(function(nome){
    var r = _renAba_(nome, DE, para); add(nome, r.n); if (!r.n) return;
    try { if (nome === MIST_SHEET) writeMisturasApp(r.map); else if (nome === BULAS_SHEET) writeBulasApp(r.map); } catch (e) {} });   // colunas legíveis
  // abas dos talhões: coluna PRODUTO do plano (as duas safras)
  var A = sh('ÁREA PLANTIO'), ids = [];
  if (A && A.getLastRow() >= 2) A.getRange(2, 1, A.getLastRow() - 1, 1).getValues().forEach(function(r){ var id = S(r[0]), up = id.toUpperCase(); if (up.indexOf('TL') === 0 || up.indexOf('NV') === 0) ids.push(id); });
  var abas = {}; ss().getSheets().forEach(function(x){ abas[x.getName()] = x; });
  ids.forEach(function(id){ var s = abas[id]; if (!s || s.getLastRow() < 10) return; var m = talColMap(s.getRange(9, 1, 1, 9).getValues()[0]);
    add('talhão ' + id, _renColuna_(s, m.produto + 1, 10, DE, para)); });
  // NF-e: memória de-para e itens já classificados
  if (sh(DEPARA_SHEET)){ var td = sheetCols_(DEPARA_SHEET, DEPARA_COLS); add(DEPARA_SHEET, _renColuna_(td.s, td.col('PRODUTO APP') + 1, 2, DE, para)); }
  if (sh(NFE_ITENS_SHEET)){ var ti = sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS); add(NFE_ITENS_SHEET, _renColuna_(ti.s, ti.col('PRODUTO APP') + 1, 2, DE, para)); }
  // PREÇOS local (VLOOKUP do PORTIFÓLIO): só quando o novo ainda não tem preço lá
  var PR = sh('PREÇOS'); if (PR && PR.getLastRow() >= 2){ var temPara = PR.getRange(2, 1, PR.getLastRow() - 1, 1).getValues().some(function(r){ return S(r[0]) === para; }); if (!temPara) add('PREÇOS', _renColuna_(PR, 1, 2, DE, para)); }
  return out;
}
// remove do razão as linhas cujo ORIGEM contenha a etiqueta [#id] (idempotência: reenviar não duplica)
function movDeleteBySource(id){ movDeleteBySources_([id]); }
// ENTRADA de estoque (compra registrada no app): 1 linha por produto na MOVIMENTAÇÃO ESTOQUE.
// Idempotente pelo id da compra (etiqueta [#id] no ORIGEM): reenviar a mesma compra não duplica.
function writeEntrada(ent){
  if (ent && ent.id) movDeleteBySources_([ent.id]);
  return { rows:movAppendRows_(entradaRows_(ent)) };
}
// linhas de ENTRADA de uma compra (sem gravar)
function entradaRows_(ent){
  var itens = (ent && ent.itens) || [], rows = [];
  var when = new Date();
  if (ent && ent.data && /^\d{4}-\d{2}-\d{2}/.test(String(ent.data))) when = new Date(String(ent.data).slice(0,10) + 'T12:00:00');
  var ehNfe = /^\d{44}$/.test(S(ent && ent.id)), loc = _localNorm_(ent && ent.local) || ESTOQUE_PADRAO_;   // v360: estoque de destino
  var origem = (ehNfe ? 'NF-e' : 'Compra') + (ent.nf ? (ehNfe ? ' ' : ' NF ') + S(ent.nf) : '') + (ent.fornecedor ? ' · ' + S(ent.fornecedor) : '') + (ent.id ? ' [#' + S(ent.id) + ']' : '');
  for (var i = 0; i < itens.length; i++){ var it = itens[i]; if (!S(it.produto)) continue;
    var vt = _vt_(it.preco, it.qtd);   // v272: custo real da nota (R$/un e total) no razão
    rows.push([when, 'ENTRADA', T_(it.produto), T_(it.un), N(it.qtd), T_(origem), T_(ent.obs), vt[0], vt[1], loc]); }
  return rows;
}
// Lista "Compras registradas" do app, compartilhada entre aparelhos: aba COMPRAS APP (KEY|JSON|ATUALIZADO,
// merge pelo _u). Grava a entrada no razão E guarda o registro inteiro. del:true = compra excluída:
// tira as linhas [#id] do razão e deixa uma "lápide" {id,del,_u} para os outros aparelhos apagarem também.
// Várias compras numa requisição só ({__entradas:[…]}): 1 leitura/escrita do razão e da COMPRAS APP.
function writeComprasApp(lista){
  lista = lista || []; var cur = readMapApp('COMPRAS APP'), m = {}, del = [], rows = [], ids = [];
  lista.forEach(function(ent){ ent = ent || {}; var id = S(ent.id), u = +ent._u || Date.now(); if (!id) return;
    ids.push(id);                                                        // confirmado (gravado ou já tinha mais novo)
    if (cur[id] && (+cur[id]._u || 0) > u) return;                       // já existe versão mais nova (ex.: excluída em outro aparelho)
    del.push(id);
    if (!ent.del) rows = rows.concat(entradaRows_(ent));
    m[id] = ent.del ? { id:id, del:true, _u:u }
      : { id:id, fornecedor:S(ent.fornecedor), data:S(ent.data), nf:S(ent.nf), obs:S(ent.obs), itens:ent.itens || [],
          nfe:ent.nfe || null, ts:ent.ts || null, local:_localNorm_(ent.local), _u:u }; });   // v360: local
  movDeleteBySources_(del);
  var n = movAppendRows_(rows);
  if (Object.keys(m).length) writeMapApp('COMPRAS APP', m);
  return { rows:n, ids:ids };
}
function writeCompraApp(ent){ return writeComprasApp([ent || {}]); }
// ===== v361: TRANSFERÊNCIA DE ESTOQUE ENTRE FAZENDAS =====
// payload __transferencia: { id:{id, data, de, para, itens:[{produto, un, qtd, custo}], obs, quem, del, _u}, … } (mapa, merge pelo _u).
// Cada transferência vira DUAS linhas no razão com a mesma etiqueta [#id]: TRANSF. SAÍDA (LOCAL = de) e TRANSF. ENTRADA (LOCAL = para),
// pelo custo médio informado pelo app. TIPO "TRANSF. …" não entra em ENTRADA/SAÍDA (total unificado e CONSUMO do PORTIFÓLIO não mudam).
// del:true apaga as linhas do razão e deixa a lápide na aba. Reenviar não duplica (movDeleteBySources_ antes de regravar).
// ===== v362: CONTAGEM FÍSICA (inventário) =====
// payload __contagem: { id:{id, data, local, status:'aberta'|'fechada', quem, obs, itens:{produto:{qtd}}, ajustes:[{produto, un, qtd(±), custo, sist, cont}], del, _u}, … }.
// Contagem FECHADA: cada ajuste vira uma linha no razão com a etiqueta [#id] — qtd > 0 = ENTRADA (sobra no físico), qtd < 0 = SAÍDA (falta),
// ORIGEM "Ajuste de inventário dd/mm/aaaa [#id]", LOCAL = estoque da contagem (unificada → padrão). Reabrir (status aberta) ou del apagam as linhas.
function writeContagens_(map){
  map = map && typeof map === 'object' ? map : {}; var cur = readMapApp(CONTAGEM_SHEET), grava = {}, del = [], rows = [], n = 0;
  Object.keys(map).forEach(function(id){ var c = map[id] || {}; id = S(c.id) || S(id); if (!id) return; var u = +c._u || Date.now();
    if (cur[id] && (+cur[id]._u || 0) > u) return;                            // já existe versão mais nova
    del.push(id); n++;
    var loc = _localNorm_(c.local) || ESTOQUE_PADRAO_, data = S(c.data).slice(0, 10), when = new Date();
    if (/^\d{4}-\d{2}-\d{2}/.test(data)) when = new Date(data + 'T12:00:00');
    var dBR = /^\d{4}-\d{2}-\d{2}/.test(data) ? data.slice(8, 10) + '/' + data.slice(5, 7) + '/' + data.slice(0, 4) : data;
    var origem = 'Ajuste de inventário ' + dBR + ' [#' + id + ']', obs = [S(c.quem), S(c.obs)].filter(Boolean).join(' · ');
    if (!c.del && S(c.status) === 'fechada') (c.ajustes || []).forEach(function(a){ var q = N(a.qtd); if (!S(a.produto) || !q) return; var vt = _vt_(a.custo, Math.abs(q));
      rows.push([when, q > 0 ? 'ENTRADA' : 'SAÍDA', T_(a.produto), T_(a.un), Math.abs(q), T_(origem), T_(obs), vt[0], vt[1], loc]); });
    grava[id] = c.del ? { id:id, del:true, _u:u } : { id:id, data:data, local:_localNorm_(c.local), status:S(c.status) === 'fechada' ? 'fechada' : 'aberta', quem:S(c.quem).slice(0, 80), obs:S(c.obs).slice(0, 200),
      itens:(c.itens && typeof c.itens === 'object') ? c.itens : {}, ajustes:(c.ajustes || []).map(function(a){ return { produto:S(a.produto), un:S(a.un), qtd:N(a.qtd), custo:N(a.custo), sist:N(a.sist), cont:N(a.cont) }; }).filter(function(a){ return a.produto && a.qtd; }),
      fechadaEm:+c.fechadaEm || '', fechadaPor:S(c.fechadaPor).slice(0, 80), _u:u }; });
  movDeleteBySources_(del);
  var nr = movAppendRows_(rows);
  if (Object.keys(grava).length) writeMapApp(CONTAGEM_SHEET, grava);
  return { rows:nr, n:n };
}
function writeTransferencias_(map){
  map = map && typeof map === 'object' ? map : {}; var cur = readMapApp(TRANSF_SHEET), grava = {}, del = [], rows = [], n = 0;
  Object.keys(map).forEach(function(id){ var t = map[id] || {}; id = S(t.id) || S(id); if (!id) return; var u = +t._u || Date.now();
    if (cur[id] && (+cur[id]._u || 0) > u) return;                            // já existe versão mais nova
    var de = _localNorm_(t.de), para = _localNorm_(t.para);
    if (!t.del && (!de || !para || de === para)) return;                      // transferência sem fazendas válidas: ignora
    del.push(id); n++;
    var when = new Date(); if (t.data && /^\d{4}-\d{2}-\d{2}/.test(String(t.data))) when = new Date(String(t.data).slice(0,10) + 'T12:00:00');
    var origem = 'Transferência ' + de + ' → ' + para + ' [#' + id + ']', obs = [S(t.quem), S(t.obs)].filter(Boolean).join(' · ');
    if (!t.del) (t.itens || []).forEach(function(it){ var q = N(it.qtd); if (!S(it.produto) || !(q > 0)) return; var vt = _vt_(it.custo, q);
      rows.push([when, 'TRANSF. SAÍDA', T_(it.produto), T_(it.un), q, T_(origem), T_(obs), vt[0], vt[1], de]);
      rows.push([when, 'TRANSF. ENTRADA', T_(it.produto), T_(it.un), q, T_(origem), T_(obs), vt[0], vt[1], para]); });
    grava[id] = t.del ? { id:id, del:true, _u:u } : { id:id, data:S(t.data).slice(0, 10), de:de, para:para, obs:S(t.obs).slice(0, 200), quem:S(t.quem).slice(0, 80),
      itens:(t.itens || []).map(function(it){ return { produto:S(it.produto), un:S(it.un), qtd:N(it.qtd), custo:N(it.custo) }; }).filter(function(it){ return it.produto && it.qtd > 0; }), _u:u }; });
  movDeleteBySources_(del);
  var nr = movAppendRows_(rows);
  if (Object.keys(grava).length) writeMapApp(TRANSF_SHEET, grava);
  return { rows:nr, n:n };
}
// ===== v384: MOVIMENTOS AVULSOS — payload __movAvulso: { id:{id, tipo, data, local, produto, un, qtd, custo, valor, pessoa, obs, ref, quem, del, _u}, … } (mapa, merge pelo _u).
// tipo: emp_rec (entrada) · emp_ced (saída) · dev_env (saída, ref = empréstimo recebido) · dev_rec (entrada, ref = empréstimo cedido) · venda (saída) ·
// compra (entrada) · outro_e · outro_s. Uma linha no razão: ENTRADA/SAÍDA, ORIGEM "<tipo> · <pessoa> [#id]", LOCAL; VALOR UNIT = custo (custo médio
// do app, ou valor ÷ qtd na compra); venda com valor: o valor vai na OBS. Reenviar substitui (movDeleteBySources_); del:true apaga a linha e deixa a lápide.
var MOVAV_TIPOS_ = { emp_rec:['ENTRADA','Empréstimo recebido'], emp_ced:['SAÍDA','Empréstimo cedido'], dev_env:['SAÍDA','Devolução de empréstimo'], dev_rec:['ENTRADA','Devolução de empréstimo'],
  venda:['SAÍDA','Venda a terceiro'], compra:['ENTRADA','Compra sem nota'], outro_e:['ENTRADA','Entrada avulsa'], outro_s:['SAÍDA','Saída avulsa'] };
function writeMovAvulsos_(map){
  map = map && typeof map === 'object' ? map : {}; var cur = readMapApp(MOVAV_SHEET), grava = {}, del = [], rows = [], n = 0;
  Object.keys(map).forEach(function(id){ var t = map[id] || {}; id = S(t.id) || S(id); if (!id) return; var u = +t._u || Date.now();
    if (cur[id] && (+cur[id]._u || 0) > u) return;                                   // já existe versão mais nova
    var T = MOVAV_TIPOS_[S(t.tipo)], loc = _localNorm_(t.local) || ESTOQUE_PADRAO_, q = N(t.qtd);
    if (!t.del && (!T || !S(t.produto) || !(q > 0))) return;                          // movimento sem tipo/produto/quantidade: ignora
    del.push(id); n++;
    if (!t.del){ var when = new Date(); if (t.data && /^\d{4}-\d{2}-\d{2}/.test(String(t.data))) when = new Date(String(t.data).slice(0,10) + 'T12:00:00');
      var origem = T[1] + (S(t.pessoa) ? ' · ' + S(t.pessoa) : '') + ' [#' + id + ']', valor = N(t.valor), custo = N(t.custo);
      if (T[0] === 'ENTRADA' && valor > 0 && !(custo > 0)) custo = valor / q;
      var obs = [S(t.quem), valor > 0 ? (T[0] === 'SAÍDA' ? 'vendido por R$ ' : 'pago R$ ') + valor.toFixed(2).replace('.', ',') : '', S(t.obs)].filter(Boolean).join(' · '), vt = _vt_(custo, q);
      rows.push([when, T[0], T_(t.produto), T_(t.un), q, T_(origem), T_(obs), vt[0], vt[1], loc]); }
    grava[id] = t.del ? { id:id, del:true, _u:u } : { id:id, tipo:S(t.tipo), data:S(t.data).slice(0, 10), local:loc, produto:S(t.produto), un:S(t.un), qtd:q, custo:N(t.custo), valor:N(t.valor),
      pessoa:S(t.pessoa).slice(0, 80), obs:S(t.obs).slice(0, 200), ref:S(t.ref), quem:S(t.quem).slice(0, 80), _u:u }; });
  movDeleteBySources_(del);
  var nr = movAppendRows_(rows);
  if (Object.keys(grava).length) writeMapApp(MOVAV_SHEET, grava);
  return { rows:nr, n:n };
}
// ---- NF-e (fase 1): memória de-para de produtos da nota -> produto do app ----
// Aba "DE-PARA NFE" (criada se faltar). Uma linha por CNPJ do emitente + código do produto na nota (cProd).
// Colunas localizadas PELO CABEÇALHO (pode reordenar/adicionar colunas na planilha sem quebrar).
var DEPARA_SHEET = 'DE-PARA NFE';
var DEPARA_COLS = ['CNPJ EMITENTE','CPROD','XPROD','PRODUTO APP','FATOR','IGNORAR','ÚLTIMO CUSTO','CONFIRMADO POR','DATA','DESTINO','MÁQUINA','TIPO GASTO'];   // v276: peça/serviço → máquina
function _hkey(t){ return S(t).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/g,''); }
function deParaSheet_(){
  var s = sh(DEPARA_SHEET);
  if (!s){ s = ss().insertSheet(DEPARA_SHEET); s.getRange(1,1,1,DEPARA_COLS.length).setValues([DEPARA_COLS]); s.setFrozenRows(1);
    fmt_(s.getRange('A:B'), '@'); }   // CNPJ e código como TEXTO (não perde zero à esquerda)
  var lastC = Math.max(1, s.getLastColumn()), head = s.getRange(1,1,1,lastC).getValues()[0], idx = {};
  for (var c = 0; c < head.length; c++){ var k = _hkey(head[c]); if (k && !(k in idx)) idx[k] = c; }
  DEPARA_COLS.forEach(function(h){ var k = _hkey(h); if (!(k in idx)){ lastC++; s.getRange(1,lastC).setValue(h); idx[k] = lastC - 1; } });
  return { s:s, idx:idx, ncol:lastC };
}
function readDeParaNfe(){
  var out = {}, s = sh(DEPARA_SHEET); if (!s) return out;
  var last = s.getLastRow(); if (last < 2) return out;
  var d = deParaSheet_(), ix = d.idx, v = s.getRange(2,1,last-1,d.ncol).getValues();
  var g = function(r,h){ return r[ix[_hkey(h)]]; };
  for (var i = 0; i < v.length; i++){ var r = v[i], cnpj = S(g(r,'CNPJ EMITENTE')).replace(/\D/g,''), cprod = S(g(r,'CPROD'));
    if (!cnpj || !cprod) continue;
    var ig = S(g(r,'IGNORAR')).toUpperCase();
    out[cnpj + '|' + cprod] = { cnpj:cnpj, cprod:cprod, xprod:S(g(r,'XPROD')), produto:S(g(r,'PRODUTO APP')), fator:N(g(r,'FATOR')) || 1,
      ignorar:(ig === 'SIM' || ig === 'TRUE' || ig === 'X' || ig === '1'), custo:N(g(r,'ÚLTIMO CUSTO')), por:S(g(r,'CONFIRMADO POR')),
      destino:S(g(r,'DESTINO')).toLowerCase(), maquina:S(g(r,'MÁQUINA')), tipoGasto:S(g(r,'TIPO GASTO')),
      data:(g(r,'DATA') instanceof Date) ? Utilities.formatDate(g(r,'DATA'), tz_(), 'yyyy-MM-dd') : S(g(r,'DATA')).slice(0,10) }; }
  return out;
}
// grava/atualiza o de-para (chave CNPJ + CPROD): atualiza a linha existente ou acrescenta no fim
function writeDeParaNfe(itens){
  itens = itens || []; if (!itens.length) return { rows:0 };
  var d = deParaSheet_(), s = d.s, ix = d.idx, last = s.getLastRow(), rows = {}, n = 0, novos = 0;
  var v = last >= 2 ? s.getRange(2,1,last-1,d.ncol).getValues() : [];
  for (var i = 0; i < v.length; i++){ var k = S(v[i][ix[_hkey('CNPJ EMITENTE')]]).replace(/\D/g,'') + '|' + S(v[i][ix[_hkey('CPROD')]]); if (k !== '|') rows[k] = i; }
  var hoje = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  itens.forEach(function(it){
    var cnpj = S(it.cnpj).replace(/\D/g,''), cprod = S(it.cprod); if (!cnpj || !cprod) return;
    var vals = {}; vals['CNPJ EMITENTE'] = cnpj; vals['CPROD'] = cprod; vals['XPROD'] = T_(it.xprod); vals['PRODUTO APP'] = it.ignorar ? '' : T_(it.produto);
    vals['FATOR'] = N(it.fator) || 1; vals['IGNORAR'] = it.ignorar ? 'SIM' : ''; vals['ÚLTIMO CUSTO'] = N(it.custo) || '';
    var mdest = _manutDest_(it.destino), desp = S(it.destino).toLowerCase() === 'despesa';   // v345: cprod "*despesa" = a nota inteira deste fornecedor é despesa (MÁQUINA guarda a categoria)
    vals['DESTINO'] = (mdest || desp) ? S(it.destino).toLowerCase() : (it.ignorar ? '' : 'estoque'); vals['MÁQUINA'] = (mdest || desp) ? T_(it.maquina) : ''; vals['TIPO GASTO'] = mdest ? T_(it.tipoGasto) : '';   // v285
    vals['CONFIRMADO POR'] = T_(it.por) || 'app'; vals['DATA'] = hoje;
    var i = rows[cnpj + '|' + cprod];
    if (i == null){ var a = []; for (var c = 0; c < d.ncol; c++) a.push(''); v.push(a); i = v.length - 1; rows[cnpj + '|' + cprod] = i; novos++; }
    Object.keys(vals).forEach(function(h){ var c = ix[_hkey(h)]; if (c != null) v[i][c] = vals[h]; });
    n++; });
  if (!n) return { rows:0 };
  if (novos){ var r0 = 2 + v.length - novos, falta = 1 + v.length - s.getMaxRows(); if (falta > 0) s.insertRowsAfter(s.getMaxRows(), falta);
    fmt_(s.getRange(r0, ix[_hkey('CNPJ EMITENTE')] + 1, novos, 1), '@'); fmt_(s.getRange(r0, ix[_hkey('CPROD')] + 1, novos, 1), '@'); }
  s.getRange(2, 1, v.length, d.ncol).setValues(v);   // 1 escrita (antes: ~11 chamadas por item)
  return { rows:n };
}
/* =====================================================================================
   NF-e — FASE 2: captura automática dos XMLs (Gmail + pasta do Drive), índice das notas,
   endpoints com token e cancelamento. Ver docs/NFE_RECEBIMENTO.md (seções 4, 5 e 11).
   ► Rode setupNfe() UMA vez pelo editor (autoriza Gmail/Drive, cria pastas/abas/token/gatilho).
   ===================================================================================== */
var NFE_CONFIG_SHEET = 'CONFIG NFE', NFE_IDX_SHEET = 'NFE RECEBIDAS', NFE_ITENS_SHEET = 'NFE ITENS', NFE_LABEL = 'NFE-OK';
var NFE_CONFIG_COLS = ['CHAVE','VALOR','OBS'];
var NFE_IDX_COLS = ['CHAVE','PRODUTOR','CNPJ EMITENTE','FORNECEDOR','Nº','SÉRIE','EMISSÃO','VALOR','TIPO','CHAVE REFERENCIADA','STATUS',
  'FILE ID','CLASSIFICADA EM','RECEBIDA EM','RECEBIDA POR','ORIGEM','OBS','CAPTURADA EM','FOTO CANHOTO','IA','IA EM','ITENS'];   // v313: ITENS = descrições do XML (busca na caixa de entrada antes da IA)   // v290: classificação automática (JSON) e quando foi feita
var NFE_ITENS_COLS = ['CHAVE','Nº ITEM','CPROD','XPROD','CFOP','UCOM','QCOM','PRODUTO APP','FATOR','QTD APP','UN APP','CUSTO UNIT. REAL','QTD RECEBIDA','IGNORAR','MÁQUINA'];
// v276: peças e serviços apropriados por máquina (não entram no estoque)
var MANUT_SHEET = 'MANUTENÇÃO MÁQUINAS';
var MANUT_COLS = ['ID','CHAVE','Nº','DATA','FORNECEDOR','CNPJ','MÁQUINA','TIPO','ITEM','QTD','UN','VALOR','PRODUTOR','OBS','ATUALIZADO','DESTINO'];   // v285: DESTINO = maquina · oficina · benfeitoria (MÁQUINA guarda a máquina ou o nome da benfeitoria)
var MANUT_KEYS = ['id','chave','nNF','data','fornecedor','cnpj','maquina','tipo','item','qtd','un','valor','produtor','obs','atualizado','destino'];
function _manutDest_(d){ d = S(d).toLowerCase(); return d === 'maquina' || d === 'oficina' || d === 'benfeitoria' || d === 'tanque'; }   // v296: tanque de combustível
function readManutencao(){ if (!sh(MANUT_SHEET)) return []; return _ler_(MANUT_SHEET, MANUT_COLS).map(function(o){ var x = {}; MANUT_KEYS.forEach(function(k, i){ var v = o[MANUT_COLS[i]]; x[k] = (v instanceof Date) ? _fmtD(v) : (typeof v === 'number' ? v : S(v)); }); return x; }); }
// regrava as linhas da nota (idempotente pela CHAVE); lista vazia = só apaga
function manutGrava_(chave, lista, cab){
  chave = S(chave); var t = sheetCols_(MANUT_SHEET, MANUT_COLS), s = t.s, last = s.getLastRow();
  if (last >= 2){ var v = s.getRange(2, t.col('CHAVE') + 1, last - 1, 1).getValues(), apagar = []; for (var i = 0; i < v.length; i++) if (S(v[i][0]) === chave) apagar.push(i + 2); _delLinhas_(s, apagar); }
  if (!lista || !lista.length) return 0; var agora = new Date(), linhas = [];
  // v443: item dividido entre máquinas (rateio) vira uma linha por parte (ID chave-n-k); item "maquina" sem máquina fica com OBS "a definir" (apropriar depois no app)
  lista.forEach(function(m, k){ var rt = _manutRateio_(m.rateio), dest = _manutDest_(m.dest) ? S(m.dest).toLowerCase() : 'maquina', maq = rt.length ? '' : S(m.maq);
    var base = { 'ID':chave + '-' + S(m.n || k + 1), 'CHAVE':chave, 'Nº':S(cab.nNF), 'DATA':S(cab.data), 'FORNECEDOR':S(cab.fornecedor), 'CNPJ':S(cab.cnpj),
      'MÁQUINA':maq, 'TIPO':S(m.tipoMaq), 'ITEM':S(m.xprod), 'QTD':N(m.qcom), 'UN':S(m.ucom), 'VALOR':N(m.valor), 'PRODUTOR':S(cab.produtor), 'OBS':S(m.obs) || (dest === 'maquina' && !maq && !rt.length ? 'a definir' : ''), 'ATUALIZADO':agora, 'DESTINO':dest };
    if (rt.length) rt.forEach(function(p, j){ var o = {}; Object.keys(base).forEach(function(h){ o[h] = base[h]; }); o['ID'] = base['ID'] + '-' + (j + 1); o['MÁQUINA'] = p.maq; o['QTD'] = Math.round(N(m.qcom) * p.pct) / 100; o['VALOR'] = Math.round(N(m.valor) * p.pct) / 100; o['OBS'] = (S(m.obs) ? S(m.obs) + ' · ' : '') + 'rateio ' + p.pct + '%'; linhas.push(o); });
    else linhas.push(base); });
  return _appendRowsByHeader_(t, linhas);
}
// v443: rateio [{maq, pct}] → só partes com máquina e % > 0, normalizadas para somar 100 (menos de 2 partes = sem rateio)
function _manutRateio_(r){ if (!r || !r.length) return []; var out = []; r.forEach(function(p){ var maq = S(p && p.maq), pct = N(p && p.pct); if (maq && pct > 0) out.push({ maq:maq, pct:pct }); });
  if (out.length < 2) return []; var tot = out.reduce(function(s, p){ return s + p.pct; }, 0); out.forEach(function(p){ p.pct = Math.round(p.pct / tot * 10000) / 100; }); return out; }
function _manutMaqTxt_(m){ var rt = _manutRateio_(m && m.rateio); return rt.length ? rt.map(function(p){ return p.maq + ' ' + p.pct + '%'; }).join(' + ') : S(m && m.maq); }
// v443: APROPRIAR DEPOIS / CORRIGIR — muda a máquina (ou divide) de uma linha da MANUTENÇÃO MÁQUINAS já gravada pela nota.
// lista: [{id, maquina, destino, tipo, rateio:[{maq,pct}], lembrar}] · id = CHAVE-nItem (as partes CHAVE-nItem-k são trocadas juntas).
// Atualiza também a coluna MÁQUINA da NFE ITENS e, com lembrar, a memória DE-PARA NFE (fornecedor + código do item).
function manutAjuste_(lista){
  lista = Array.isArray(lista) ? lista : [lista]; if (!sh(MANUT_SHEET)) return { rows:0, erro:'aba MANUTENÇÃO MÁQUINAS não existe' };
  var t = sheetCols_(MANUT_SHEET, MANUT_COLS), s = t.s, n = 0, erros = [], agora = new Date(), dep = [], ti = null;
  lista.forEach(function(a){ var id = S(a && a.id); if (!id) return;
    var last = s.getLastRow(), v = last >= 2 ? s.getRange(2, 1, last - 1, t.ncol).getValues() : [], cID = t.col('ID'), achou = [], base = null, qtd = 0, val = 0;
    for (var i = 0; i < v.length; i++){ var rid = S(v[i][cID]); if (rid === id || rid.indexOf(id + '-') === 0){ achou.push(i + 2); var o = _rowObj(t, v[i]); if (!base) base = o; qtd += N(o[_hkey('QTD')]); val += N(o[_hkey('VALOR')]); } }
    if (!base){ erros.push(id.slice(-8) + ': linha não encontrada'); return; }
    var rt = _manutRateio_(a.rateio), dest = _manutDest_(a.destino) ? S(a.destino).toLowerCase() : S(base[_hkey('DESTINO')]).toLowerCase() || 'maquina', maq = rt.length ? '' : S(a.maquina);
    if (dest === 'oficina' && !maq && !rt.length) maq = 'Oficina';
    var g = function(h){ return base[_hkey(h)]; }, tipo = S(a.tipo) || S(g('TIPO'));
    var linha = { 'ID':id, 'CHAVE':S(g('CHAVE')), 'Nº':S(g('Nº')), 'DATA':g('DATA') instanceof Date ? _fmtD(g('DATA')) : S(g('DATA')), 'FORNECEDOR':S(g('FORNECEDOR')), 'CNPJ':S(g('CNPJ')), 'MÁQUINA':maq, 'TIPO':tipo, 'ITEM':S(g('ITEM')), 'QTD':qtd, 'UN':S(g('UN')), 'VALOR':val, 'PRODUTOR':S(g('PRODUTOR')), 'OBS':(maq || rt.length) ? 'apropriada no app' : 'a definir', 'ATUALIZADO':agora, 'DESTINO':dest };
    _delLinhas_(s, achou); var novas = [];
    if (rt.length) rt.forEach(function(p, j){ var o = {}; Object.keys(linha).forEach(function(h){ o[h] = linha[h]; }); o['ID'] = id + '-' + (j + 1); o['MÁQUINA'] = p.maq; o['QTD'] = Math.round(qtd * p.pct) / 100; o['VALOR'] = Math.round(val * p.pct) / 100; o['OBS'] = 'rateio ' + p.pct + '% (app)'; novas.push(o); });
    else novas.push(linha);
    n += _appendRowsByHeader_(t, novas);
    // NFE ITENS: coluna MÁQUINA do item (chave = 44 dígitos, nº do item logo depois do hífen)
    var chave = id.slice(0, 44), nItem = id.slice(45).split('-')[0], cprod = '', xprod = '';
    try { ti = ti || sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS); var lastI = ti.s.getLastRow();
      if (lastI >= 2){ var vi = ti.s.getRange(2, 1, lastI - 1, ti.ncol).getValues(), cC = ti.col('CHAVE'), cN = ti.col('Nº ITEM');
        for (var r = 0; r < vi.length; r++) if (S(vi[r][cC]) === chave && S(vi[r][cN]) === nItem){ _setCells_(ti, r + 2, { 'MÁQUINA':_manutMaqTxt_({ maq:maq, rateio:rt }) }); cprod = S(vi[r][ti.col('CPROD')]); xprod = S(vi[r][ti.col('XPROD')]); break; } } } catch (e) { Logger.log('ajuste itens ' + id + ': ' + e); }
    if (a.lembrar !== false && cprod && S(g('CNPJ'))) dep.push({ cnpj:S(g('CNPJ')), cprod:cprod, xprod:xprod || S(g('ITEM')), produto:'', fator:1, ignorar:false, destino:dest, maquina:rt.length ? rt.map(function(p){ return p.maq + ':' + p.pct; }).join('|') : maq, tipoGasto:tipo }); });
  if (dep.length) try { writeDeParaNfe(dep); } catch (e) { Logger.log('ajuste de-para: ' + e); }
  return { rows:n, erro:erros.join('; ') };
}
var NFE_TEXTO = ['CHAVE','PRODUTOR','CNPJ EMITENTE','Nº','SÉRIE','CHAVE REFERENCIADA','CPROD','CFOP','LOGIN','PIN NOVO','PIN',
  'CPF','PARTICIPANTE','DOC Nº','CÓDIGO','CAD ITR','AGÊNCIA','CONTA','IMÓVEL','IMÓVEL PADRÃO','PARCELA','TÍTULO',
  'CEP','COD MUNICÍPIO','CAEPF','INSCRIÇÃO ESTADUAL','NÚMERO','TELEFONE','NÚMERO BANCO','CPF/CNPJ','CNPJ'];   // financeiro (v273–v275)   // colunas guardadas como texto

// aba com colunas achadas PELO CABEÇALHO (cria a aba/colunas que faltarem; colunas de texto não perdem zero à esquerda)
function sheetCols_(name, cols){
  var s = sh(name), novas = [];
  if (!s){ s = ss().insertSheet(name); s.getRange(1,1,1,cols.length).setValues([cols]); s.setFrozenRows(1); novas = cols.slice(); }
  var lastC = Math.max(1, s.getLastColumn()), head = s.getRange(1,1,1,lastC).getValues()[0], idx = {};
  for (var c = 0; c < head.length; c++){ var k = _hkey(head[c]); if (k && !(k in idx)) idx[k] = c; }
  cols.forEach(function(h){ var k = _hkey(h); if (!(k in idx)){ lastC++; s.getRange(1,lastC).setValue(h); idx[k] = lastC - 1; novas.push(h); } });
  // colunas de texto (chave, CNPJ, código): formato texto só quando a coluna é criada (não perde zero à esquerda)
  novas.forEach(function(h){ if (NFE_TEXTO.indexOf(h) >= 0) fmt_(s.getRange(1, idx[_hkey(h)] + 1, s.getMaxRows(), 1), '@'); });
  return { s:s, idx:idx, ncol:lastC, col:function(h){ return idx[_hkey(h)]; } };
}
function _rowObj(t, r){ var o = {}; Object.keys(t.idx).forEach(function(k){ o[k] = r[t.idx[k]]; }); return o; }
function _fmtD(v){ return (v instanceof Date) ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : S(v).slice(0,10); }
function _fmtDT(v){ return (v instanceof Date) ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm') : S(v); }

// ---- configuração (aba CONFIG NFE: CHAVE | VALOR | OBS) ----
// Durante a captura, config e pastas são lidas 1x só (_NFE_MEMO_); antes eram relidas a cada XML (lento no Drive).
var _NFE_MEMO_ = null;
function nfeConfig_(){
  if (_NFE_MEMO_ && _NFE_MEMO_.cfg) return _NFE_MEMO_.cfg;
  if (_LER_MEMO_ && _LER_MEMO_.__nfeCfg) return _LER_MEMO_.__nfeCfg;   // v431: uma leitura por montagem do pacote
  var cfg = nfeConfigLer_(); if (_NFE_MEMO_) _NFE_MEMO_.cfg = cfg; if (_LER_MEMO_) _LER_MEMO_.__nfeCfg = cfg; return cfg;
}
function nfeConfigLer_(){
  var s = sh(NFE_CONFIG_SHEET), cfg = { token:'', pasta:'', produtores:[], diasParado:30, email:false, extra:[], extraDias:60, auto:false, autoMax:50000, autoConf:90, transitoDias:7 }; if (!s) return cfg;   // v344: extra = pastas só de leitura · v348: aprovação automática e trânsito parado
  var last = s.getLastRow(); if (last < 2) return cfg;
  var v = s.getRange(2,1,last-1,2).getValues();
  var ant = '';
  v.forEach(function(r){ var k = _hkey(r[0]), val = S(r[1]);
    if (!k && ant === 'PRODUTOR') k = 'PRODUTOR';   // CPF/CNPJ na linha de baixo sem "PRODUTOR" na coluna A: continua a lista
    ant = k;
    if (k === 'TOKEN') cfg.token = val; else if (k === 'PASTANFE') cfg.pasta = val;
    else if (k === 'PRODUTOR' && val) cfg.produtores.push(_doc_(r[1]));
    else if (k === 'DIASCONTRATOPARADO' && val !== '') cfg.diasParado = N(val);
    else if (k === 'LEREMAIL') cfg.email = /^(SIM|S|1|TRUE|X)$/i.test(val);
    else if (k === 'PASTAEXTRA' && val) val.split(/[,;\s]+/).forEach(function(x){ var m = String(x).match(/[-\w]{25,}/); if (m && cfg.extra.indexOf(m[0]) < 0) cfg.extra.push(m[0]); })   // aceita ID ou link, várias linhas
    else if (k === 'PASTAEXTRADIAS' && val !== '') cfg.extraDias = N(val)
    else if (k === 'AUTOAPROVAR') cfg.auto = /^(SIM|S|1|TRUE|X)$/i.test(val)   // v348
    else if (k === 'AUTOVALORMAX' && val !== '') cfg.autoMax = N(val)
    else if (k === 'AUTOCONFIANCA' && val !== '') cfg.autoConf = N(val)
    else if (k === 'TRANSITODIAS' && val !== '') cfg.transitoDias = N(val); });
  try { finProdutoresAtivos_().forEach(function(d){ if (cfg.produtores.indexOf(d) < 0) cfg.produtores.push(d); }); } catch (e) {}   // v273: aba PRODUTORES também conta
  return cfg;
}
function nfeTokenOk_(tk){ var t = nfeConfig_().token; return !!t && S(tk) === t; }
function _pasta(parent, nome){ var it = parent.getFoldersByName(nome); return it.hasNext() ? it.next() : parent.createFolder(nome); }
function nfePastas_(cfg){
  if (_NFE_MEMO_ && _NFE_MEMO_.pastas) return _NFE_MEMO_.pastas;
  var raiz = DriveApp.getFolderById(cfg.pasta);
  var p = { raiz:raiz, entrada:_pasta(raiz,'Entrada'), xml:_pasta(raiz,'XML'), rejeitados:_pasta(raiz,'Rejeitados') };
  if (_NFE_MEMO_) _NFE_MEMO_.pastas = p; return p;
}
// Rode UMA vez pelo editor do Apps Script (menu de funções → setupNfe → Executar). Pode rodar de novo sem problema.
function setupNfe(){
  var t = sheetCols_(NFE_CONFIG_SHEET, NFE_CONFIG_COLS), cfg = nfeConfig_(), s = t.s;
  var add = function(k, v, obs){ s.appendRow([k, v, obs]); };
  if (!cfg.token){ add('TOKEN', Utilities.getUuid().replace(/-/g,''), 'Cole este token no app: Sincronizar → Token da NF-e (uma vez por aparelho). Não compartilhe.'); }
  var pasta = null; try { if (cfg.pasta) pasta = DriveApp.getFolderById(cfg.pasta); } catch (e) { pasta = null; }
  if (!pasta){ pasta = _pasta(DriveApp.getRootFolder(), 'NFe'); add('PASTA NFE', pasta.getId(), 'Pasta NFe no Drive (Entrada / XML / Rejeitados). Jogue XML manual em NFe/Entrada.'); }
  var temProd = s.getLastRow() >= 2 && s.getRange(2,1,s.getLastRow()-1,1).getValues().some(function(r){ return _hkey(r[0]) === 'PRODUTOR'; });
  var temDias = s.getLastRow() >= 2 && s.getRange(2,1,s.getLastRow()-1,1).getValues().some(function(r){ return _hkey(r[0]) === 'DIASCONTRATOPARADO'; });
  if (!temDias) add('DIAS CONTRATO PARADO', 30, 'Alerta quando um contrato de entrega futura fica esse nº de dias sem remessa.');
  if (!temProd) add('PRODUTOR', '', 'Coloque aqui o CPF ou CNPJ de cada produtor (uma linha PRODUTOR por produtor). Só notas para eles entram.');
  nfePastas_(nfeConfig_());
  sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS); sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS);
  var tem = ScriptApp.getProjectTriggers().some(function(g){ return g.getHandlerFunction() === 'capturarNfe'; });
  if (!tem) ScriptApp.newTrigger('capturarNfe').timeBased().everyMinutes(15).create();
  var temEmail = s.getLastRow() >= 2 && s.getRange(2,1,s.getLastRow()-1,1).getValues().some(function(r){ return _hkey(r[0]) === 'LEREMAIL'; });
  if (!temEmail) add('LER E-MAIL', 'NÃO', 'SIM = também busca os XML no Gmail. NÃO = só a pasta NFe/Entrada do Drive (você coloca os XML lá).');
  var ks = s.getLastRow() >= 2 ? s.getRange(2,1,s.getLastRow()-1,1).getValues().map(function(r){ return _hkey(r[0]); }) : [];   // v344
  if (ks.indexOf('PASTAEXTRA') < 0) add('PASTA EXTRA', '', 'Opcional: ID ou link de OUTRA pasta do Drive onde chegam XML (ex.: a pasta do ano onde o e-mail salva os anexos). Só lê, nunca move. Compartilhe a pasta com a conta desta planilha (leitor basta). Pode repetir a linha.');
  if (ks.indexOf('PASTAEXTRADIAS') < 0) add('PASTA EXTRA DIAS', 60, 'Na pasta extra, a busca normal só lê arquivos dos últimos N dias (todas as subpastas). "Varrer tudo" no app lê sem prazo.');
  if (ks.indexOf('AUTOAPROVAR') < 0) add('AUTO APROVAR', 'NÃO', 'SIM = nota de rotina (fornecedor conhecido pelo de-para, IA confiante, valor dentro do limite, não é armazém nem entrada em dobro) vai para EM TRÂNSITO sozinha. O app mostra "aprovadas sozinhas" com desfazer.');   // v348
  if (ks.indexOf('AUTOVALORMAX') < 0) add('AUTO VALOR MÁX', 50000, 'Nota acima deste valor (R$) sempre passa por uma pessoa.');
  if (ks.indexOf('AUTOCONFIANCA') < 0) add('AUTO CONFIANÇA', 90, 'Confiança mínima da IA (%) na nota e em cada item para aprovar sozinha.');
  if (ks.indexOf('TRANSITODIAS') < 0) add('TRÂNSITO DIAS', 7, 'Nota em trânsito há mais dias que isso sem recebimento aparece no sino do app (cobrar o operador).');
  return 'NF-e configurada: pastas, abas, token e gatilho de 15 min (lê a pasta NFe/Entrada).';
}

// ---- leitura do XML (XmlService; procura pelo NOME local, com ou sem namespace) ----
function _xfirst(el, name){ if (!el) return null; var k = el.getChildren();
  for (var i = 0; i < k.length; i++) if (k[i].getName() === name) return k[i];
  for (var j = 0; j < k.length; j++){ var r = _xfirst(k[j], name); if (r) return r; } return null; }
function _xall(el, name, out){ out = out || []; if (!el) return out; el.getChildren().forEach(function(c){ if (c.getName() === name) out.push(c); else _xall(c, name, out); }); return out; }
function _xt(el, name){ var x = _xfirst(el, name); return x ? S(x.getText()) : ''; }
// v307: MESMA tabela do app (CFOP_TAB em app.js) — 3 últimos dígitos, para 1/2/3 (entrada) e 5/6/7 (saída)
var CFOP_TAB_ = [[/^(10[1-9]|11[0-5]|11[89]|12[0-5]|40[1-5])$/,'VENDA'],[/^922$/,'FATURAMENTO'],[/^11[67]$/,'REMESSA'],[/^(65[1-9]|66[0-7])$/,'COMBUSTIVEL'],[/^55[1-5]$/,'ATIVO'],[/^55[67]$/,'CONSUMO'],
  [/^91[01]$/,'BONIFICACAO'],[/^91[23]$/,'DEMONSTRACAO'],[/^(91[56]|933)$/,'CONSERTO'],[/^(90[1-3]|92[45])$/,'INDUSTRIALIZACAO'],[/^(20[1-9]|210|41[0-3])$/,'DEVOLUCAO'],[/^25[1-8]$/,'ENERGIA'],[/^(30[1-7]|35[1-9]|360)$/,'SERVICO'],[/^(91[7-9]|92[01])$/,'VASILHAME'],
  [/^50[12]$/,'VENDA'],[/^50[34]$/,'DEVOLUCAO'],[/^(905|923|934)$/,'DEPOSITO'],[/^90[67]$/,'RETORNO_DEP']];   // v317: fim específico de exportação · depósito/armazém geral · retorno de depósito
var NFE_TIPO_ORD_ = ['FATURAMENTO','REMESSA','VENDA','COMBUSTIVEL','ATIVO','CONSUMO','BONIFICACAO','INDUSTRIALIZACAO','CONSERTO','DEVOLUCAO','DEMONSTRACAO','VASILHAME','ENERGIA','SERVICO','DEPOSITO','RETORNO_DEP'];
var NFE_TIPO_NOTA_IGN_ = { ESTORNO:1, DEPOSITO:1, RETORNO_DEP:1 };   // v317: a nota inteira fica fora do estoque — a captura já a marca IGNORADA com o motivo
function nfeTipoCfopGs_(cfop){ var c = S(cfop).replace(/\D/g,''); if (!/^[1-7]\d{3}$/.test(c)) return 'OUTRA'; var f = c.slice(1);
  for (var i = 0; i < CFOP_TAB_.length; i++) if (CFOP_TAB_[i][0].test(f)) return CFOP_TAB_[i][1];
  return 'OUTRA'; }
function nfeTipoNotaGs_(tipos){ for (var i = 0; i < NFE_TIPO_ORD_.length; i++) if (tipos.indexOf(NFE_TIPO_ORD_[i]) >= 0) return NFE_TIPO_ORD_[i]; return 'OUTRA'; }
// v314: tipo da NOTA além do CFOP dos itens (mesma regra do app, nfeTipoDaNota). NF-e de ENTRADA de terceiro sem CFOP de compra
// (ex.: 2949 "remessa de troca/entrada") = fornecedor recebendo mercadoria de volta → RETORNO; saída x949 com natureza
// "troca/reposição/garantia" → TROCA (reposição sem cobrança).
// v347: nota de ARMAZÉM GERAL pelo TEXTO (mesma regra do app, nfeArmazemTexto): emitente "ARMAZÉNS GERAIS", ou natureza da
// operação de depósito/retorno + NF de venda citada nas observações. Nota de entrada (tpNF 0) = depósito; de saída = retorno.
var RX_ARMAZEM_ = /ARMAZ[EÉ]NS?\s+GERA(?:L|IS)\b|ARMAZ[EÉ]M\s+GERAL|DEP[OÓ]SITO\s+FECHADO|\bARMAZENAGEM\b/i, RX_NATOP_ARM_ = /DEP[OÓ]SITO\s+FECHADO|ARMAZ[EÉ]M\s+GERAL|ARMAZ[EÉ]NS\s+GERAIS|ARM\.?\s*GERAL|\bARMAZENAGEM\b|RETORNO\s+(?:DE\s+)?MERC\w*\s+DEPOS/i;
function nfeArmazemTextoGs_(fornecedor, natOp, tpNF, nfVenda){ var nat = S(natOp), emitArm = RX_ARMAZEM_.test(S(fornecedor)), natArm = RX_NATOP_ARM_.test(nat);
  if (!emitArm && !(natArm && S(nfVenda))) return '';
  if (S(tpNF) === '0' || (/ENTRADA|REMESSA/i.test(nat) && !/RETORNO/i.test(nat))) return 'DEPOSITO';
  return 'RETORNO_DEP'; }
function nfeTipoNotaCompleto_(tipoCfop, tpNF, cfopCompra, producao, natOp, finNFe, fornecedor, nfVenda){
  if (S(finNFe) === '3' || /\bestorno\b/i.test(S(natOp))) return 'ESTORNO';   // v317: NF-e de ajuste
  if (tipoCfop === 'DEPOSITO' || tipoCfop === 'RETORNO_DEP') return tipoCfop;   // v317: armazém geral
  if ((tipoCfop === 'OUTRA' || tipoCfop === 'VASILHAME' || tipoCfop === 'INDUSTRIALIZACAO') && !cfopCompra && !producao){ var arm = nfeArmazemTextoGs_(fornecedor, natOp, tpNF, nfVenda); if (arm) return arm; }   // v347: CFOP genérico, texto de armazém
  if (tpNF === '0' && !cfopCompra && !producao) return 'RETORNO';
  if (tipoCfop === 'OUTRA' && /troca|reposi|substitui|garantia/i.test(S(natOp))) return 'TROCA';
  return tipoCfop; }
// v304: o arquivo não é NF-e de produto — diz O QUE ele é, para a pessoa entender por que não entrou
function nfeTipoOutro_(root){ var rn = S(root.getName()), tem = function(n){ return rn === n || !!_xfirst(root, n); };
  if (tem('infCte') || tem('infCTe') || /^cte/i.test(rn)) return 'CT-e (conhecimento de frete) — o app só trata NF-e de produto';
  if (tem('infNFCom') || /nfcom/i.test(rn)) return 'NFCom (conta de telecom/internet) — o app só trata NF-e de produto';
  if (tem('infMDFe') || /mdfe/i.test(rn)) return 'MDF-e (manifesto de transporte) — o app só trata NF-e de produto';
  if (tem('infNfse') || tem('Nfse') || tem('CompNfse') || tem('NFSe') || tem('infDPS') || tem('DPS') || tem('ConsultarNfseResposta') || /nfse|dps/i.test(rn)) return 'NFS-e (nota de serviço) — não entra no estoque; se precisar, lance no Financeiro';
  if (/^(NFe|nfeProc)$/i.test(rn)) return 'NF-e sem o bloco infNFe (arquivo incompleto)';
  return 'não é XML de NF-e (raiz <' + rn + '>)'; }
function nfeEventoNome_(tp){ return { '110110':'carta de correção', '110111':'cancelamento', '110140':'EPEC (contingência)', '210200':'confirmação da operação (manifesto do destinatário)', '210210':'ciência da operação (manifesto)', '210220':'desconhecimento da operação (manifesto)', '210240':'operação não realizada (manifesto)' }[S(tp)] || ('evento ' + S(tp)); }
// v312: o item é PRODUÇÃO da fazenda (grão/fruta a granel)? "SEMENTE DE MILHO", "FARELO DE SOJA", "ÓLEO" etc. são insumos
var RX_GRAO_ = /\b(SOJA|MILHO|FEIJ[AÃ]O|LARANJA|SORGO|TRIGO|ALGOD[AÃ]O|ARROZ|GIRASSOL)\b/i, RX_NAO_GRAO_ = /SEMENTE|SEM\.|FARELO|RA[CÇ][AÃ]O|[OÓ]LEO|ADUBO|FERTIL|INOCUL|TRATAD|FUNGIC|HERBIC|INSETIC|DEFENS|CALC[AÁ]RIO|GESSO|SUBSTRATO|MUDA|H[IÍ]BRIDO|\bHIB\b|\bTS\b|KIT|VACINA|SUPLEMENTO/i;
function nfeEhGrao_(x){ x = S(x); return RX_GRAO_.test(x) && !RX_NAO_GRAO_.test(x); }
// v312: a decisão "venda do produtor" numa função só (testável). Contranota do comprador = NF-e de ENTRADA (tpNF 0);
// CFOP 1xxx numa nota de SAÍDA (tpNF 1) é erro do ERP do fornecedor (ex.: 1662 numa venda de lubrificante) — é compra.
function nfeEhVendaProd_(n, cfg, origem){
  if (n.tipo && NFE_TIPO_NOTA_IGN_[n.tipo]) return false;   // v317: estorno, soja depositada em armazém, retorno de depósito
  var emitProd = cfg.produtores.indexOf(n.cnpj) >= 0 || origem === 'balança' || (n.producao && n.tpNF !== '0' && !n.entrada && /^\d{11}$/.test(n.cnpj));   // produtor emitindo · balança · CPF vendendo grão
  var entradaReal = n.tpNF === '0' && (n.cfopCompra == null ? true : !!n.cfopCompra);   // v314: 2949 "troca/entrada" não é contranota — é o fornecedor recebendo produto de volta
  return !!(emitProd || (entradaReal && (cfg.produtores.indexOf(n.dest) >= 0 || n.producao)) || (n.tpNF === '0' && n.producao));
}
function nfeLerGs_(txt){
  var root = XmlService.parse(txt).getRootElement();
  var ev = _xfirst(root, 'infEvento') || (root.getName() === 'infEvento' ? root : null);
  if (ev && !_xfirst(root, 'infNFe')){
    var ret = _xfirst(root, 'retEvento');
    return { evento:true, tp:_xt(ev,'tpEvento'), chave:_xt(ev,'chNFe'), cstat:ret ? _xt(ret,'cStat') : '', data:_xt(ev,'dhEvento').slice(0,10) };
  }
  var inf = _xfirst(root, 'infNFe'); if (!inf) return { erro:nfeTipoOutro_(root) };   // v304: diz o que o arquivo é
  var prot = _xfirst(root, 'infProt'), ide = _xfirst(inf,'ide'), emit = _xfirst(inf,'emit'), dest = _xfirst(inf,'dest');
  var dets = _xall(inf,'det'), tipos = dets.map(function(d){ return nfeTipoCfopGs_(_xt(d,'CFOP')); });
  var cfops = dets.map(function(d){ return S(_xt(d,'CFOP')); }), xprods = dets.map(function(d){ return S(_xt(d,'xProd')); });   // v288
  var tipo = nfeTipoNotaGs_(tipos);   // v307
  var natOp = _xt(ide,'natOp'), tpNF = _xt(ide,'tpNF'), cfopCompra = tipos.some(function(t){ return t === 'VENDA' || t === 'FATURAMENTO' || t === 'REMESSA'; });   // v314
  var producao = xprods.length > 0 && xprods.every(function(x){ return nfeEhGrao_(x); });
  var finNFe = _xt(ide,'finNFe'), infCpl = S(_xt(_xfirst(inf,'infAdic'),'infCpl')).slice(0, 600), mv = infCpl.match(/NF\.?\s*(?:de\s*)?venda:?\s*(\d{3,9})|venda\s*(\d{4,9})\b/i);   // v317
  tipo = nfeTipoNotaCompleto_(tipo, tpNF, cfopCompra, producao, natOp, finNFe, _xt(emit,'xNome'), mv ? (mv[1] || mv[2]) : '');   // v314: RETORNO / TROCA · v317: ESTORNO / DEPOSITO · v347: armazém pelo texto
  var idAttr = inf.getAttribute('Id');
  return { chave:(prot && _xt(prot,'chNFe')) || (idAttr ? S(idAttr.getValue()).replace(/^NFe/,'') : ''), temProt:!!prot, cstat:prot ? _xt(prot,'cStat') : '',
    nNF:_xt(ide,'nNF'), serie:_xt(ide,'serie'), emissao:(_xt(ide,'dhEmi') || _xt(ide,'dEmi')).slice(0,10),
    cnpj:(_xt(emit,'CNPJ') || _xt(emit,'CPF')).replace(/\D/g,''), fornecedor:_xt(emit,'xNome'),
    dest:(_xt(dest,'CNPJ') || _xt(dest,'CPF')).replace(/\D/g,''), destNome:_xt(dest,'xNome'), tpNF:_xt(ide,'tpNF'), vNF:parseFloat(_xt(_xfirst(inf,'ICMSTot'),'vNF')) || 0,
    ref:_xt(ide,'refNFe'), tipo:tipo, itens:tipos.length, natOp:natOp, cfopCompra:cfopCompra, finNFe:finNFe, nfVenda:mv ? (mv[1] || mv[2]) : '',   // v314 · v317
    entregaDoc:(_xt(_xfirst(inf,'entrega'),'CNPJ') || _xt(_xfirst(inf,'entrega'),'CPF')).replace(/\D/g,''), entregaNome:_xt(_xfirst(inf,'entrega'),'xNome'),   // v318: local de entrega (armazém)
    autXml:_xall(inf,'autXML').map(function(a){ return (_xt(a,'CNPJ') || _xt(a,'CPF')).replace(/\D/g,''); }).filter(Boolean),
    entrada:tpNF === '0' || (cfops.length > 0 && cfops.every(function(c){ return /^[12]/.test(c); })),   // contranota do comprador
    producao:producao, xprods:xprods };   // v288: só produtos que a fazenda produz · v312: "SEMENTE DE MILHO" não é produção
}
// texto do arquivo respeitando a codificação declarada (UTF-8 ou ISO-8859-1)
function _blobTxt(b){ var t = b.getDataAsString('UTF-8'); if (/encoding=["']ISO-8859-1["']/i.test(t.slice(0,120))) t = b.getDataAsString('ISO-8859-1'); return t.replace(/^﻿/,''); }
// arquivos XML dentro de um anexo/arquivo (abre .zip)
function _nfeBlobs(b){ var n = S(b.getName()).toLowerCase(), ct = S(b.getContentType()).toLowerCase();
  if (/\.zip$/.test(n) || ct.indexOf('zip') >= 0){ try { return Utilities.unzip(b).filter(function(x){ return /\.xml$/i.test(x.getName()); }); } catch (e) { return []; } }
  if (/\.xml$/.test(n) || ct.indexOf('xml') >= 0) return [b];
  return []; }
function _nfeLinha_(t, chave){ var s = t.s, last = s.getLastRow(); if (last < 2) return 0;
  var v = s.getRange(2, t.col('CHAVE') + 1, last - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (S(v[i][0]) === chave) return i + 2; return 0; }
// grava células pelo cabeçalho. Chave, CPF/CNPJ e códigos vão SEMPRE como TEXTO: sem isso o Sheets transforma
// os 44 dígitos da chave em número (5,2E+43), perde dígitos e a nota não é mais achada (duplica, não reabre…).
function _setCells_(t, row, vals){   // v431: em bloco — 1 leitura + 1 gravação por linha (antes: 2 a 3 chamadas por célula)
  var hs = Object.keys(vals).filter(function(h){ var c = t.col(h); return typeof c === 'number' && c >= 0; }); if (!hs.length) return;
  var cols = hs.map(function(h){ return t.col(h) + 1; }), c0 = Math.min.apply(null, cols), c1 = Math.max.apply(null, cols), span = c1 - c0 + 1;
  var rg = t.s.getRange(row, c0, 1, span), vs = rg.getValues()[0], fs = rg.getFormulas()[0], fm = null, mudaFmt = false;
  for (var i = 0; i < span; i++) if (fs[i]) vs[i] = fs[i];   // célula com fórmula fica com a fórmula
  hs.forEach(function(h){ var i = t.col(h) + 1 - c0;
    if (NFE_TEXTO.indexOf(h) >= 0 || h === 'ID'){ if (!fm) fm = rg.getNumberFormats()[0]; if (fm[i] !== '@'){ fm[i] = '@'; mudaFmt = true; } vs[i] = S(vals[h]); }
    else vs[i] = typeof vals[h] === 'string' ? T_(vals[h]) : vals[h]; });
  if (mudaFmt){ try { rg.setNumberFormats([fm]); } catch (e) {} }   // v498: aba em "Tabela" recusa formato
  rg.setValues([vs]); }
// apaga linhas (números 1-based, em qualquer ordem) em BLOCOS seguidos — 1 chamada por bloco (antes: 1 por linha)
function _delLinhas_(s, linhas){
  linhas = linhas.slice().sort(function(a, b){ return b - a; });
  for (var k = 0; k < linhas.length;){ var fim = linhas[k], ini = fim;
    while (k + 1 < linhas.length && linhas[k + 1] === ini - 1){ ini--; k++; }
    s.deleteRows(ini, fim - ini + 1); k++; }
}
// várias linhas NOVAS de uma vez, pelo cabeçalho: chave/CNPJ/códigos como TEXTO; texto de usuário sem virar fórmula.
// 1 escrita para todas (antes: ~2 chamadas por CÉLULA — uma nota de 30 itens passava de 60 s com a planilha travada)
function _appendRowsByHeader_(t, objs){
  if (!objs.length) return 0;
  var s = t.s, n = objs.length, r0 = _novaLinha_(s), falta = r0 + n - 1 - s.getMaxRows();
  if (falta > 0) s.insertRowsAfter(s.getMaxRows(), falta);
  var txt = {};
  var rows = objs.map(function(o){ var a = []; for (var c = 0; c < t.ncol; c++) a.push('');
    Object.keys(o).forEach(function(h){ var c = t.col(h); if (c == null) return; var v = o[h];
      if (NFE_TEXTO.indexOf(h) >= 0 || h === 'ID'){ a[c] = S(v); txt[c] = 1; } else a[c] = (typeof v === 'string') ? T_(v) : v; });
    return a; });
  Object.keys(txt).forEach(function(c){ fmt_(s.getRange(r0, +c + 1, n, 1), '@'); });
  s.getRange(r0, 1, n, t.ncol).setValues(rows);
  return n;
}
// linha NOVA no fim da aba. ATENÇÃO: appendRow de uma linha VAZIA não conta para o getLastRow do Google —
// o jeito antigo (appendRow vazio + getLastRow) escrevia POR CIMA da última linha (e, na 1ª nota, do cabeçalho).
function _novaLinha_(s){ var r = s.getLastRow() + 1, mx = s.getMaxRows(); if (r > mx) s.insertRowsAfter(mx, r - mx); return r; }
// CONSERTO das abas que o erro acima estragou: se a linha 1 (cabeçalho) tem DADOS (chave de 44 dígitos),
// a aba é renomeada para "… (COM ERRO dd/mm)" (fica guardada) e nasce uma nova, limpa, na próxima leitura.
// A NFE RECEBIDAS é refeita relendo os XML já guardados em NFe/XML (nada se perde).
function _cabecalhoEstragado_(s){
  if (!s || s.getLastRow() < 1) return false;
  return s.getRange(1, 1, 1, Math.max(1, s.getLastColumn())).getValues()[0].some(function(v){
    return (typeof v === 'number' && Math.abs(v) > 1e30) || /\d{44}/.test(S(v)); });
}
function nfeRepararAbas_(){
  var feito = [];
  [[NFE_IDX_SHEET, NFE_IDX_COLS], [NFE_ITENS_SHEET, NFE_ITENS_COLS], [NFE_PEND_SHEET, NFE_PEND_COLS]].forEach(function(a){
    var s = sh(a[0]); if (!_cabecalhoEstragado_(s)) return;
    s.setName(a[0] + ' (COM ERRO ' + Utilities.formatDate(new Date(), tz_(), 'dd/MM HH:mm') + ')');
    sheetCols_(a[0], a[1]); feito.push(a[0]); });
  if (feito.indexOf(NFE_IDX_SHEET) >= 0){   // refaz o índice das notas a partir dos XML guardados (notas antes, cancelamentos depois)
    var cfg = nfeConfig_(); if (cfg.pasta){ var xml = nfePastas_(cfg).xml, arqs = [], it = xml.getFolders();
      while (it.hasNext()){ var fi = it.next().getFiles(); while (fi.hasNext()) arqs.push(fi.next()); }
      arqs.sort(function(a, b){ return (/-canc\.xml$/.test(a.getName()) ? 1 : 0) - (/-canc\.xml$/.test(b.getName()) ? 1 : 0); });
      arqs.forEach(function(f){ try { processarXmlNfe(_blobTxt(f.getBlob()), 'refeita (conserto)'); } catch (e) {} }); } }
  return feito;
}
// CPF/CNPJ só com dígitos; se a planilha guardou como número e comeu o zero da frente, devolve (11 = CPF, 14 = CNPJ)
function _doc_(v){ var d = S(v).replace(/\D/g, ''); if (typeof v === 'number' && d){ while (d.length < 11) d = '0' + d; if (d.length > 11 && d.length < 14) while (d.length < 14) d = '0' + d; } return d; }
// CONSERTO: linhas da NFE RECEBIDAS cuja CHAVE virou número. Relê a chave (e CNPJ/destinatário) do XML guardado
// (FILE ID) e regrava como texto; depois tira as linhas repetidas da mesma nota que ainda não andaram.
function nfeRepararChaves_(){
  try { nfeRepararAbas_(); } catch (e) {}
  var s = sh(NFE_IDX_SHEET); if (!s || s.getLastRow() < 2) return 0;
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), v = s.getRange(2, 1, s.getLastRow() - 1, t.ncol).getValues(), n = 0;
  v.forEach(function(r, i){ var ch = r[t.col('CHAVE')], id = S(r[t.col('FILE ID')]);
    if (typeof ch === 'string' && /^\d{44}$/.test(ch.trim())) return;
    if (!id || (ch === '' || ch == null)) return;
    try { var x = nfeLerGs_(_blobTxt(DriveApp.getFileById(id).getBlob())); if (!/^\d{44}$/.test(S(x.chave))) return;
      _setCells_(t, i + 2, { 'CHAVE':x.chave, 'CNPJ EMITENTE':x.cnpj, 'PRODUTOR':x.dest }); v[i][t.col('CHAVE')] = x.chave; n++; } catch (e) {} });
  if (n){   // linhas repetidas da mesma nota: fica a MAIS ADIANTADA (recebida/em trânsito… > a classificar > ignorada)
    var peso = function(st){ return st === 'IGNORADA' ? 0 : st === '' ? 1 : st === 'A CLASSIFICAR' ? 2 : 3; };
    var fica = {}, apagar = [];
    v.forEach(function(r, i){ var ch = S(r[t.col('CHAVE')]), st = S(r[t.col('STATUS')]).toUpperCase(); if (!/^\d{44}$/.test(ch)) return;
      var f = fica[ch]; if (!f){ fica[ch] = { i:i, p:peso(st) }; return; }
      if (peso(st) > f.p && f.p < 3){ apagar.push(f.i + 2); fica[ch] = { i:i, p:peso(st) }; }       // esta é mais adiantada: troca
      else if (peso(st) < 3) apagar.push(i + 2); });                                                  // só apaga as que não andaram
    apagar.sort(function(a, b){ return b - a; }).forEach(function(r){ s.deleteRow(r); }); }
  return n;
}
// "Cadastrar como produtor" (app): nova linha PRODUTOR na CONFIG NFE + reabre as notas IGNORADAS desse destinatário
function nfeAddProdutor_(p){
  var doc = _doc_(p && p.doc); if (!/^(\d{11}|\d{14})$/.test(doc)) return { rows:0, erro:'CPF/CNPJ inválido' };
  var c = sheetCols_(NFE_CONFIG_SHEET, NFE_CONFIG_COLS);
  if (nfeConfig_().produtores.indexOf(doc) < 0){ var r = _novaLinha_(c.s);
    _setCells_(c, r, { 'CHAVE':'PRODUTOR', 'OBS':'cadastrado pelo app' }); var vr = c.s.getRange(r, c.col('VALOR') + 1); fmt_(vr, '@'); vr.setValue(doc); }
  nfeRepararChaves_();
  return { rows:nfeReavaliarIgnoradas_() };
}
// notas IGNORADAS só por "destinatário fora da lista" cujo CPF/CNPJ JÁ está na lista PRODUTOR → voltam para A CLASSIFICAR
// v312: notas marcadas "VENDA PRODUTOR" pela regra antiga (CFOP 1xxx numa nota de saída) voltam a ser compra — só as ainda A CLASSIFICAR
function nfeReavaliarVendas_(){
  var s = sh(NFE_IDX_SHEET); if (!s || s.getLastRow() < 2) return 0;
  var cfg = nfeConfig_(), t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), n = 0, lidas = 0;
  var prV = PropertiesService.getScriptProperties(), vistos = {}, agoraV = Date.now(), mudouV = false;   // v431: chave → quando foi reavaliada (não relê o XML por 24 h)
  try { vistos = JSON.parse(prV.getProperty('NFE_REAV_VISTOS') || '{}') || {}; } catch (eV) { vistos = {}; }
  s.getRange(2, 1, s.getLastRow() - 1, t.ncol).getValues().forEach(function(r, i){
    var tipoAtual = S(r[t.col('TIPO')]).toUpperCase(), chaveV = S(r[t.col('CHAVE')]);
    if (chaveV && vistos[chaveV] && agoraV - vistos[chaveV] < 86400000) return;
    if (lidas >= 15 || S(r[t.col('STATUS')]).toUpperCase() !== 'A CLASSIFICAR' || (tipoAtual !== 'VENDA PRODUTOR' && tipoAtual !== 'OUTRA') || S(r[t.col('ORIGEM')]) === 'balança') return;   // v314: OUTRA pode virar TROCA/RETORNO
    var fid = S(r[t.col('FILE ID')]); if (!fid) return; lidas++; if (chaveV){ vistos[chaveV] = agoraV; mudouV = true; }
    try { var nx = nfeLerGs_(_blobTxt(DriveApp.getFileById(fid).getBlob())); if (!nx || nx.erro || nfeEhVendaProd_(nx, cfg, S(r[t.col('ORIGEM')]))) return;
      var novo = nx.tipo || 'OUTRA'; if (tipoAtual === 'OUTRA' && novo === 'OUTRA') return;
      if (NFE_TIPO_NOTA_IGN_[novo]){ var cel = { 'TIPO':novo, 'STATUS':'IGNORADA', 'OBS':nfeAutoIgnora_(nx) };
        if (novo === 'ESTORNO') try { nfeMarcaEstornada_(t, nx); } catch (e3) {} else try { var lg = nfeArmazemLiga_(t, nx); if (lg) cel['CHAVE REFERENCIADA'] = lg; } catch (e4) {}   // v318
        _setCells_(t, i + 2, cel); n++; return; }   // v317
      var obs = novo === 'RETORNO' ? 'era "' + (tipoAtual === 'OUTRA' ? 'outra operação' : 'venda do produtor') + '" — é mercadoria voltando ao fornecedor (NF-e de entrada do fornecedor, troca/devolução): nada entra no estoque'
        : novo === 'TROCA' ? 'era "outra operação" — é reposição do fornecedor (troca), sem cobrança'
        : 'era "venda do produtor" pela regra antiga — é compra (nota de saída do fornecedor)';
      _setCells_(t, i + 2, { 'TIPO':novo, 'PRODUTOR':nx.dest, 'CNPJ EMITENTE':nx.cnpj, 'FORNECEDOR':nx.fornecedor, 'OBS':obs }); n++; } catch (e) {} });
  if (mudouV){ try { var lim = agoraV - 7 * 86400000; for (var kv in vistos) if (!(vistos[kv] > lim)) delete vistos[kv]; prV.setProperty('NFE_REAV_VISTOS', JSON.stringify(vistos)); } catch (eS) {} }   // v431
  return n;
}
// v347: varredura do passado — nota RECEBIDA (aprovada como compra) que é de ARMAZÉM GERAL: TIPO depósito/retorno/estorno, ou
// emitente com "ARMAZÉNS GERAIS" (notas aprovadas antes da v317, quando o CFOP 1934/5906 caía em "outra operação").
// Ganha o alerta ⚠ (aparece na caixa de entrada do app com o botão "Desfazer recebimento"). Não lê XML: só a linha do índice.
var OBS_ARMAZEM_RECEBIDA_ = '⚠ recebida como compra, mas é nota de armazém geral (depósito/retorno): a compra é a NF de venda do fornecedor — desfaça o recebimento';
function nfeMarcaArmazemRecebidas_(){
  var s = sh(NFE_IDX_SHEET); if (!s || s.getLastRow() < 2) return 0;
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), n = 0, comEstoque = null;   // só notas com item que foi para o estoque (PRODUTO APP) — nota de serviço do armazém registrada como despesa fica em paz
  var temEstoque = function(ch){ if (!comEstoque){ comEstoque = {}; try { _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS).forEach(function(i){ if (S(i['PRODUTO APP']) && N(i['QTD APP']) > 0) comEstoque[S(i['CHAVE'])] = 1; }); } catch (e) {} } return !!comEstoque[ch]; };
  s.getRange(2, 1, s.getLastRow() - 1, t.ncol).getValues().forEach(function(r, i){
    var st = S(r[t.col('STATUS')]).toUpperCase(); if (st !== 'RECEBIDA' && st !== 'RECEBIDA SEM XML') return;
    var obs = S(r[t.col('OBS')]); if (obs.indexOf('⚠') === 0) return;
    var tipo = S(r[t.col('TIPO')]).toUpperCase(), forn = S(r[t.col('FORNECEDOR')]);
    if (!NFE_TIPO_NOTA_IGN_[tipo] && !RX_ARMAZEM_.test(forn)) return;
    if (!temEstoque(S(r[t.col('CHAVE')]))) return;
    _setCells_(t, i + 2, { 'OBS':OBS_ARMAZEM_RECEBIDA_ + (obs ? ' · ' + obs : '') }); n++; });
  return n;
}
function nfeReavaliarIgnoradas_(){
  var s = sh(NFE_IDX_SHEET); if (!s || s.getLastRow() < 2) return 0;
  var prod = nfeConfig_().produtores; if (!prod.length) return 0;
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), n = 0;
  s.getRange(2, 1, s.getLastRow() - 1, t.ncol).getValues().forEach(function(r, i){
    if (S(r[t.col('STATUS')]).toUpperCase() === 'IGNORADA' && /fora da lista/.test(S(r[t.col('OBS')])) && prod.indexOf(_doc_(r[t.col('PRODUTOR')])) >= 0){
      _setCells_(t, i + 2, { 'STATUS':'A CLASSIFICAR', 'OBS':'' }); n++; } });
  return n;
}
function _salvaXml_(pastas, chave, emissao, txt, sufixo){
  var mes = _pasta(pastas.xml, S(emissao).slice(0,7) || 'sem-data'), nome = chave + '-' + (sufixo || 'nfe') + '.xml', it = mes.getFilesByName(nome);
  return it.hasNext() ? it.next().getId() : mes.createFile(nome, txt, 'application/xml').getId(); }   // (MimeType.XML não existe no Apps Script)
// PROCESSA 1 XML: valida → (cancelamento) → sem duplicar → salva no Drive → linha na NFE RECEBIDAS
// devolve {status:'nova'|'duplicada'|'ignorada'|'cancelada'|'rejeitada', chave, motivo}
function processarXmlNfe(txt, origem){
  var cfg = nfeConfig_(); if (!cfg.pasta) return { status:'rejeitada', motivo:'NF-e não configurada (rode setupNfe)' };
  var n; try { n = nfeLerGs_(txt); } catch (e) { return { status:'rejeitada', motivo:'XML inválido' }; }
  if (n.erro) return { status:'rejeitada', motivo:n.erro };
  var pastas = nfePastas_(cfg), t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), agora = new Date();
  if (n.evento){   // eventos: só o CANCELAMENTO (110111) muda algo
    if (n.tp !== '110111') return { status:'rejeitada', chave:n.chave, motivo:nfeEventoNome_(n.tp) + ' — evento da NF-e, não muda estoque nem valores' };   // v304
    if (['135','136','155'].indexOf(n.cstat) < 0) return { status:'rejeitada', chave:n.chave, motivo:'cancelamento não homologado (cStat ' + n.cstat + ')' };
    _salvaXml_(pastas, n.chave, n.data, txt, 'canc');
    var rc = _nfeLinha_(t, n.chave);
    if (!rc){ rc = _novaLinha_(t.s);
      _setCells_(t, rc, { 'CHAVE':n.chave, 'STATUS':'CANCELADA', 'ORIGEM':origem, 'OBS':'cancelamento chegou antes da nota', 'CAPTURADA EM':agora }); return { status:'cancelada', chave:n.chave }; }
    var st = S(t.s.getRange(rc, t.col('STATUS') + 1).getValue()).toUpperCase();
    if (st === 'CANCELADA') return { status:'duplicada', chave:n.chave };
    var obs = (st === 'RECEBIDA' || st === 'RECEBIDA SEM XML') ? '⚠ CANCELADA DEPOIS DA ENTRADA NO ESTOQUE — conferir com o fornecedor e ajustar o estoque' : 'cancelada pelo emitente em ' + n.data;
    _setCells_(t, rc, { 'STATUS':'CANCELADA', 'OBS':obs });
    try { finCancelaTitulos_(n.chave, 'nota cancelada pelo emitente'); } catch (e) {}   // v273: títulos em aberto da nota
    try { abastDaNotaApaga_(n.chave); } catch (e) {}   // v309: diesel/Arla que esta nota pôs no tanque
    var refC = S(t.s.getRange(rc, t.col('CHAVE REFERENCIADA') + 1).getValue()); if (refC) _atualizaContrato_(refC);   // remessa cancelada devolve o saldo ao contrato
    return { status:'cancelada', chave:n.chave, alerta:(st === 'RECEBIDA' || st === 'RECEBIDA SEM XML') };
  }
  if (!n.temProt) return { status:'rejeitada', chave:n.chave, motivo:'XML sem protocolo de autorização' };
  if (n.cstat !== '100') return { status:'rejeitada', chave:n.chave, motivo:'nota não autorizada (cStat ' + n.cstat + ')' };
  if (!/^\d{44}$/.test(n.chave)) return { status:'rejeitada', motivo:'chave inválida' };
  var row = _nfeLinha_(t, n.chave);
  if (row && S(t.s.getRange(row, t.col('FILE ID') + 1).getValue())){   // mesma nota 2× não duplica
    if (origem !== 'pdf' && S(t.s.getRange(row, t.col('ORIGEM') + 1).getValue()) === 'pdf') return nfeXmlSubstituiPdf_(t, row, n, txt, origem, pastas);   // v346: o XML oficial chegou depois do DANFE em PDF
    return { status:'duplicada', chave:n.chave, motivo:'já estava na planilha (' + (S(t.s.getRange(row, t.col('STATUS') + 1).getValue()) || '—') + ')' }; }
  if (origem === 'pdf' && row) return { status:'duplicada', chave:n.chave, motivo:'PDF: a nota já estava na planilha' };   // v346: linha sem XML (ex.: recebida sem XML) não é sobrescrita por um PDF
  // v277: VENDA DO PRODUTOR — nota emitida por um produtor cadastrado, ou contranota de ENTRADA (tpNF 0) do comprador com o produtor como destinatário
  var emitProd = cfg.produtores.indexOf(n.cnpj) >= 0 || origem === 'balança';
  var vendaProd = nfeEhVendaProd_(n, cfg, origem);   // v312: só NF-e de ENTRADA (tpNF 0) vale como contranota — CFOP 1xxx numa nota de saída do fornecedor é compra
  if (vendaProd && !emitProd && n.tpNF !== '0') emitProd = true;   // CPF vendendo grão (emitente é o produtor, mesmo sem cadastro)
  var fora = !vendaProd && cfg.produtores.length && cfg.produtores.indexOf(n.dest) < 0;
  var fileId = _salvaXml_(pastas, n.chave, n.emissao, txt, origem === 'pdf' ? 'danfe' : 'nfe');   // v346: o XML montado do PDF tem outro nome, para o oficial poder substituí-lo
  var vals = { 'CHAVE':n.chave, 'PRODUTOR':n.dest, 'CNPJ EMITENTE':n.cnpj, 'FORNECEDOR':n.fornecedor, 'Nº':n.nNF, 'SÉRIE':n.serie,
    'EMISSÃO':n.emissao, 'VALOR':n.vNF, 'TIPO':n.tipo, 'CHAVE REFERENCIADA':n.ref, 'FILE ID':fileId, 'ORIGEM':origem, 'CAPTURADA EM':agora, 'ITENS':(n.xprods || []).slice(0, 8).join(' | ').slice(0, 300) };   // v313
  if (vendaProd){ vals['TIPO'] = 'VENDA PRODUTOR'; vals['PRODUTOR'] = emitProd ? n.cnpj : n.dest; vals['CNPJ EMITENTE'] = emitProd ? n.dest : n.cnpj; vals['FORNECEDOR'] = emitProd ? n.destNome : n.fornecedor; }   // FORNECEDOR/CNPJ = comprador
  var stRow = row ? S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase() : '';
  if (row && stRow === 'RECEBIDA SEM XML'){            // caminhão chegou antes do XML: a nota casa sozinha com o recebimento
    vals['STATUS'] = 'RECEBIDA'; vals['OBS'] = '⚠ XML chegou depois do recebimento na fazenda — conferir produto, fator e custo (Reclassificar)';
    _setCells_(t, row, vals); if (n.ref) _atualizaContrato_(n.ref);
    try { finTitulosDaNota_(n.chave, null, null, ''); } catch (e) { Logger.log('títulos (casada) ' + n.chave + ': ' + e); }   // v309: a nota recebida sem XML ganha os títulos a pagar
    return { status:'casada', chave:n.chave, motivo:vals['OBS'] }; }
  if (row && stRow === 'CANCELADA'){ vals['OBS'] = 'cancelamento recebido antes da nota'; }           // já estava CANCELADA: completa os dados, mantém o status
  else { vals['STATUS'] = fora ? 'IGNORADA' : 'A CLASSIFICAR';   // v447: linha que já existia sem status (sem FILE ID) é tratada como nota nova — antes ficava sem status e sumia do app
    vals['OBS'] = (fora && emitProd) ? 'nota de saída emitida pelo produtor para ' + n.dest + ' (' + S(n.tipo).toLowerCase() + ') — não é compra, nada entra' : fora ? 'destinatário ' + n.dest + ' fora da lista de produtores (CONFIG NFE)' : vendaProd ? 'venda do produtor — conferir em Compras (Conferir venda)' : (cfg.produtores.length ? '' : 'lista de produtores vazia na CONFIG NFE — conferir destinatário');
    var ai = nfeAutoIgnora_(n); if (ai){ vals['STATUS'] = 'IGNORADA'; vals['OBS'] = ai;   // v317: estorno / depósito / retorno de depósito
      if (n.tipo !== 'ESTORNO') try { var lig = nfeArmazemLiga_(t, n); if (lig) vals['CHAVE REFERENCIADA'] = lig; } catch (e) { Logger.log('armazém ' + n.chave + ': ' + e); } }   // v318: ligada à NF de venda
    if (row && stRow) vals['OBS'] = (vals['OBS'] ? vals['OBS'] + ' · ' : '') + 'linha já existia como ' + stRow.toLowerCase() + ' sem XML';
    if (!row) row = _novaLinha_(t.s); }
  _setCells_(t, row, vals);
  if (n.tipo === 'ESTORNO') try { nfeMarcaEstornada_(t, n); } catch (e) { Logger.log('estorno ' + n.chave + ': ' + e); }   // v317: a nota anulada ganha o alerta ⚠
  return { status: !vals['STATUS'] ? 'cancelada' : (vals['STATUS'] === 'IGNORADA' ? 'ignorada' : 'nova'), chave:n.chave, motivo:vals['OBS'] || '', dest:(fora && !emitProd) ? n.dest : '' };   // v445: saída do produtor não sugere cadastrar o comprador
}
// ===== v346: DANFE em PDF — a IA lê o PDF, a planilha monta um XML mínimo e ele segue o caminho normal (ORIGEM "pdf") =====
function _dv44_(ch){ ch = S(ch); if (!/^\d{44}$/.test(ch) || ch.slice(20, 22) !== '55') return false; var s = 0, w = 2; for (var i = 42; i >= 0; i--){ s += (+ch[i]) * w; w = w === 9 ? 2 : w + 1; } var r = s % 11; return (r < 2 ? 0 : 11 - r) === +ch[43]; }
function _xmlEsc_(v){ return S(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _numIa_(v){ if (typeof v === 'number') return isFinite(v) ? v : 0; var s = S(v).replace(/[R$\s]/g, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); var n = parseFloat(s); return isFinite(n) ? n : 0; }
function _dataIa_(v){ v = S(v); var m = v.match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})/); if (m) return m[3] + '-' + m[2] + '-' + m[1]; m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''; }
// a IA lê o PDF (documento) e devolve os campos da nota; devolve {erro} quando não dá
function _danfeIa_(key, blob){
  var b64; try { b64 = Utilities.base64Encode(blob.getBytes()); } catch (e) { return { erro:'não consegui ler o arquivo' }; }
  var system = 'Você extrai os dados de um DANFE (documento auxiliar da NF-e brasileira) em PDF, de uma fazenda de grãos. Responda SOMENTE com JSON válido, sem comentários nem markdown. Números com ponto decimal, sem separador de milhar. Datas no formato AAAA-MM-DD. ' +
    'Formato: {"chave":"44 dígitos","nNF":"","serie":"","emissao":"","natOp":"","tpNF":"saida|entrada","emitente":{"doc":"CNPJ ou CPF só dígitos","nome":""},"destinatario":{"doc":"só dígitos","nome":""},' +
    '"itens":[{"n":1,"codigo":"","descricao":"","cfop":"","un":"","qtd":0,"vun":0,"vprod":0}],"total":0,"parcelas":[{"n":"","venc":"AAAA-MM-DD","valor":0}],"forma_pagamento":"dinheiro|cartao_credito|cartao_debito|pix|boleto|outro|sem_pagamento","obs":"informações complementares, até 300 caracteres"}. ' +
    'Copie a chave de acesso exatamente (44 dígitos, pode vir com espaços). Se um campo não existir no PDF, deixe vazio ou 0. Liste TODOS os itens.';
  var payload = { model:IA_MODELO, max_tokens:8000, system:system, messages:[{ role:'user', content:[{ type:'document', source:{ type:'base64', media_type:'application/pdf', data:b64 } }, { type:'text', text:'Extraia os dados deste DANFE.' }] }] };
  var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
  catch (e) { return { erro:'IA sem resposta: ' + e }; }
  var code = resp.getResponseCode(), body = resp.getContentText();
  if (code !== 200) return { erro:'IA recusou (HTTP ' + code + '): ' + body.slice(0, 120) };
  var d; try { var j = JSON.parse(body), texto = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim(); d = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)); }
  catch (e) { return { erro:'IA respondeu fora do formato' }; }
  return _danfeSaneia_(d);
}
// só aceita o que faz sentido: chave com DV, itens com descrição, números válidos
function _danfeSaneia_(d){ d = d && typeof d === 'object' ? d : {};
  var chave = S(d.chave).replace(/\D/g, ''), em = d.emitente || {}, de = d.destinatario || {};
  var itens = (Array.isArray(d.itens) ? d.itens : []).map(function(it, i){ it = it || {}; var qtd = _numIa_(it.qtd), vun = _numIa_(it.vun), vprod = _numIa_(it.vprod); if (!vprod && qtd && vun) vprod = +(qtd * vun).toFixed(2); if (!vun && qtd && vprod) vun = +(vprod / qtd).toFixed(4);
    return { n:+it.n || (i + 1), codigo:S(it.codigo) || String(i + 1), descricao:S(it.descricao).slice(0, 120), cfop:S(it.cfop).replace(/\D/g, '').slice(0, 4) || '5102', un:S(it.un).toUpperCase().slice(0, 6) || 'UN', qtd:qtd || 1, vun:vun, vprod:vprod }; }).filter(function(it){ return it.descricao; });
  var total = _numIa_(d.total); if (!total) total = +itens.reduce(function(s, it){ return s + it.vprod; }, 0).toFixed(2);
  var parc = (Array.isArray(d.parcelas) ? d.parcelas : []).map(function(p, i){ p = p || {}; return { n:S(p.n) || String(i + 1), venc:_dataIa_(p.venc), valor:_numIa_(p.valor) }; }).filter(function(p){ return p.valor > 0 && p.venc; });
  var TP = { dinheiro:'01', cartao_credito:'03', cartao_debito:'04', pix:'17', boleto:'15', outro:'99', sem_pagamento:'90' };
  var out = { chave:chave, nNF:S(d.nNF).replace(/\D/g, ''), serie:S(d.serie).replace(/\D/g, ''), emissao:_dataIa_(d.emissao), natOp:S(d.natOp).slice(0, 60), tpNF:/entrada/i.test(S(d.tpNF)) ? '0' : '1',
    cnpj:S(em.doc).replace(/\D/g, ''), fornecedor:S(em.nome).slice(0, 80), dest:S(de.doc).replace(/\D/g, ''), destNome:S(de.nome).slice(0, 80), itens:itens, total:total, parcelas:parc, tPag:TP[S(d.forma_pagamento)] || '', obs:S(d.obs).slice(0, 300) };
  if (!itens.length) out.erro = 'a IA não encontrou itens no PDF';
  return out;
}
// XML mínimo (nfeProc com protNFe cStat 100) a partir dos dados lidos — o parser do app e o da planilha leem igual ao oficial
function _danfeXml_(d){
  var ch = d.chave, cuf = ch.slice(0, 2), serie = String(+ch.slice(22, 25)), nNF = String(+ch.slice(25, 34)), cnpj = d.cnpj || ch.slice(6, 20).replace(/^0+/, '');
  var emitTag = cnpj.length === 11 ? 'CPF' : 'CNPJ', destTag = d.dest.length === 11 ? 'CPF' : 'CNPJ', em = d.emissao || Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  var dets = d.itens.map(function(it){ return '<det nItem="' + it.n + '"><prod><cProd>' + _xmlEsc_(it.codigo) + '</cProd><xProd>' + _xmlEsc_(it.descricao) + '</xProd><CFOP>' + it.cfop + '</CFOP><uCom>' + _xmlEsc_(it.un) + '</uCom><qCom>' + it.qtd.toFixed(4) + '</qCom><vUnCom>' + it.vun.toFixed(4) + '</vUnCom><vProd>' + it.vprod.toFixed(2) + '</vProd></prod><imposto><ICMS><ICMS00><orig>0</orig></ICMS00></ICMS></imposto></det>'; }).join('');
  var cobr = d.parcelas.length ? '<cobr>' + d.parcelas.map(function(p){ return '<dup><nDup>' + _xmlEsc_(p.n) + '</nDup><dVenc>' + p.venc + '</dVenc><vDup>' + p.valor.toFixed(2) + '</vDup></dup>'; }).join('') + '</cobr>' : '';
  var pag = d.tPag ? '<pag><detPag><tPag>' + d.tPag + '</tPag><vPag>' + d.total.toFixed(2) + '</vPag></detPag></pag>' : '';
  var cpl = 'DANFE em PDF lido por IA — confira os valores.' + (d.obs ? ' ' + d.obs : '');
  return '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe' + ch + '" versao="4.00"><ide><cUF>' + cuf + '</cUF><natOp>' + _xmlEsc_(d.natOp || 'VENDA') + '</natOp><mod>55</mod><serie>' + serie + '</serie><nNF>' + nNF + '</nNF><dhEmi>' + em + 'T12:00:00-03:00</dhEmi><tpNF>' + d.tpNF + '</tpNF><finNFe>1</finNFe></ide>' +
    '<emit><' + emitTag + '>' + cnpj + '</' + emitTag + '><xNome>' + _xmlEsc_(d.fornecedor || 'FORNECEDOR (PDF)') + '</xNome></emit><dest><' + destTag + '>' + d.dest + '</' + destTag + '><xNome>' + _xmlEsc_(d.destNome) + '</xNome></dest>' + dets +
    '<total><ICMSTot><vNF>' + d.total.toFixed(2) + '</vNF></ICMSTot></total>' + cobr + pag + '<infAdic><infCpl>' + _xmlEsc_(cpl) + '</infCpl></infAdic></infNFe></NFe><protNFe><infProt><chNFe>' + ch + '</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>';
}
// um PDF da pasta: chave no nome → já está? senão a IA lê → XML mínimo → processarXmlNfe(…, 'pdf'). Devolve o mesmo formato dos XML.
function nfeLerPdf_(file, passo){
  var nome = S(file.getName()), m = nome.match(/(\d{44})/), chN = (m && _dv44_(m[1])) ? m[1] : '';
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS);
  if (chN){ var row = _nfeLinha_(t, chN); if (row) return { status:'duplicada', chave:chN, motivo:'PDF: a nota já estava na planilha (' + (S(t.s.getRange(row, t.col('STATUS') + 1).getValue()) || '—') + ')' }; }
  var key = iaChave_(); if (!key) return { status:'rejeitada', chave:chN, motivo:'PDF: para ler o DANFE é preciso a IA ligada (ANTHROPIC_KEY nas Propriedades do Script)' };
  var blob = file.getBlob(); try { if (blob.getBytes().length > 8 * 1024 * 1024) return { status:'rejeitada', motivo:'PDF maior que 8 MB' }; } catch (e) {}
  var d = _danfeIa_(key, blob); if (d.erro) return { status:'rejeitada', chave:chN, motivo:'PDF: ' + d.erro };
  var chave = _dv44_(d.chave) ? d.chave : chN; if (!chave) return { status:'rejeitada', motivo:'PDF sem chave de acesso legível (44 dígitos)' };
  d.chave = chave;
  var r = passo(function(){ return processarXmlNfe(_danfeXml_(d), 'pdf'); });
  if (r.status === 'nova' || r.status === 'ignorada') r.motivo = (r.motivo ? r.motivo + ' · ' : '') + 'lido do DANFE em PDF pela IA — confira os valores';
  return r;
}
// o XML oficial chegou depois do PDF: substitui o arquivo; a classificar → atualiza os dados; já recebida → só avisa se o total mudou
function nfeXmlSubstituiPdf_(t, row, n, txt, origem, pastas){
  var fileId = _salvaXml_(pastas, n.chave, n.emissao, txt, 'nfe'), st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase(), vPdf = N(t.s.getRange(row, t.col('VALOR') + 1).getValue());
  var vals = { 'FILE ID':fileId, 'ORIGEM':origem + ' (xml)' };
  if (st === 'A CLASSIFICAR' || st === 'IGNORADA'){ vals['PRODUTOR'] = n.dest; vals['CNPJ EMITENTE'] = n.cnpj; vals['FORNECEDOR'] = n.fornecedor; vals['Nº'] = n.nNF; vals['SÉRIE'] = n.serie; vals['EMISSÃO'] = n.emissao; vals['VALOR'] = n.vNF; vals['TIPO'] = n.tipo; vals['CHAVE REFERENCIADA'] = n.ref; vals['ITENS'] = (n.xprods || []).slice(0, 8).join(' | ').slice(0, 300); vals['IA'] = ''; vals['IA EM'] = ''; vals['OBS'] = 'XML oficial substituiu o DANFE em PDF'; }
  else vals['OBS'] = Math.abs(vPdf - n.vNF) > 0.01 ? '⚠ XML oficial com total ' + n.vNF.toFixed(2) + ' ≠ PDF ' + vPdf.toFixed(2) + ' — conferir (Reclassificar)' : 'XML oficial chegou depois do DANFE em PDF (valores iguais)';
  _setCells_(t, row, vals);
  return { status:'casada', chave:n.chave, motivo:vals['OBS'] };
}
// v317: motivo de IGNORADA para a nota que fica fora do estoque por natureza (estorno, depósito em armazém, retorno de depósito)
// v318: armazém geral — acha a NF de VENDA do fornecedor que esta nota de depósito/retorno acompanha:
// pelo nº citado nas observações ("NF venda: 179873") + mesmo produtor (desempate: CNPJ autorizado no XML = emitente da venda);
// senão pela referência (retorno → nota de depósito → a venda que ela já ligou). Devolve a chave ou ''.
function nfeAchaVenda_(t, n){
  var s = t.s, last = s.getLastRow(); if (last < 2) return '';
  var num = S(n.nfVenda).replace(/^0+/, ''), cands = [];
  if (num){ var v = s.getRange(2, 1, last - 1, t.ncol).getValues();
    for (var i = 0; i < v.length; i++){ var r = v[i];
      if (S(r[t.col('Nº')]).replace(/^0+/, '') === num && _doc_(r[t.col('PRODUTOR')]) === S(n.dest) && /^\d{44}$/.test(S(r[t.col('CHAVE')])) && S(r[t.col('CHAVE')]) !== S(n.chave) && !NFE_TIPO_NOTA_IGN_[S(r[t.col('TIPO')])]) cands.push(r); }
    if (cands.length > 1 && n.autXml && n.autXml.length){ var c2 = cands.filter(function(r){ return n.autXml.indexOf(S(r[t.col('CNPJ EMITENTE')])) >= 0; }); if (c2.length) cands = c2; }
    if (cands.length) return S(cands[0][t.col('CHAVE')]); }
  if (/^\d{44}$/.test(S(n.ref))){ var row = _nfeLinha_(t, S(n.ref));
    if (row){ var rr = S(t.s.getRange(row, t.col('CHAVE REFERENCIADA') + 1).getValue()), tp = S(t.s.getRange(row, t.col('TIPO') + 1).getValue());
      if (/^\d{44}$/.test(rr) && (tp === 'DEPOSITO' || tp === 'RETORNO_DEP')) return rr; } }
  return '';
}
// v318: liga a nota do armazém à NF de venda e anota nela o passo ("no armazém" / "saiu do armazém — receber")
function nfeArmazemLiga_(t, n){
  var ch = nfeAchaVenda_(t, n); if (!ch) return '';
  var row = _nfeLinha_(t, ch); if (!row) return '';
  var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase(), obs = S(t.s.getRange(row, t.col('OBS') + 1).getValue());
  if (obs.indexOf('⚠') === 0) return ch;   // alerta tem prioridade
  var txt = n.tipo === 'DEPOSITO' ? '🏬 no armazém ' + S(n.fornecedor) + ' desde ' + S(n.emissao) + ' (NF de depósito nº ' + S(n.nNF) + ')'
    : '🚛 saiu do armazém ' + S(n.fornecedor) + ' em ' + S(n.emissao) + ' (NF nº ' + S(n.nNF) + ') — receber na fazenda; o DANFE do armazém serve';
  if (st === 'EM TRÂNSITO' || st === 'A CLASSIFICAR' || st === 'A ENTREGAR') _setCells_(t, row, { 'OBS':txt });
  return ch;
}
function nfeAutoIgnora_(n){
  if (!n || !NFE_TIPO_NOTA_IGN_[n.tipo]) return '';
  var refN = /^\d{44}$/.test(S(n.ref)) ? String(+S(n.ref).slice(25,34)) : '', venda = S(n.nfVenda);
  if (n.tipo === 'ESTORNO') return 'estorno (NF-e de ajuste)' + (refN ? ' da nota nº ' + refN : '') + ' — nada entra; se a nota anulada foi aprovada, desfaça';
  if (n.tipo === 'DEPOSITO') return 'depósito / armazém geral — a compra é a nota de venda do fornecedor' + (venda ? ' (NF nº ' + venda + ')' : '') + '; nada entra por esta';
  return 'retorno de depósito (entrega pelo armazém) — a compra é a nota de venda do fornecedor' + (venda ? ' (NF nº ' + venda + ')' : refN ? ' (remessa nº ' + refN + ')' : '') + ': receba essa, não esta';
}
// v317: a nota referenciada por um estorno recebe o alerta ⚠ (aparece na caixa de entrada do app)
function nfeMarcaEstornada_(t, n){
  var ref = S(n.ref); if (!/^\d{44}$/.test(ref)) return 0;
  var row = _nfeLinha_(t, ref); if (!row) return 0;
  var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase();
  _setCells_(t, row, { 'OBS':'⚠ ESTORNADA pelo emitente — NF-e nº ' + S(n.nNF) + ' de ' + S(n.emissao) + ' anula esta nota' + (st === 'VENDA' ? '; a venda foi aprovada: desfaça (Conferir venda → Não é venda)' : st === 'RECEBIDA' ? '; a entrada foi feita: reclassifique ou exclua a compra' : '') });
  return 1;
}
// GATILHO (a cada 15 min): Gmail + pasta NFe/Entrada. Também roda pelo botão "Atualizar" do app (?acao=capturar).
// - Um e-mail/arquivo com problema NÃO trava os outros: o erro fica anotado e o resto segue.
// - A TRAVA da planilha é pega por ARQUIVO (poucos segundos), não pela busca inteira: as gravações do app
//   (compras, execução…) passam no meio da busca em vez de ficar esperando / dar "planilha ocupada".
// - Tem limite de tempo (maxMs): o que faltar fica para a próxima busca (e-mail sem o rótulo NFe é relido;
//   arquivo continua na Entrada). Gatilho: ~4 min (o Google corta em 6). Botão Atualizar: ~25 s.
// O resultado da última busca fica guardado (propriedade NFE_CAPTURA) e aparece no app.
function capturarNfe(maxMs){
  var gatilho = typeof maxMs !== 'number';   // o gatilho de 15 min chama com um "evento"; o botão Atualizar com o tempo
  maxMs = +maxMs || 240000;
  var t0 = Date.now(), pr = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock();
  // só UMA busca por vez (gatilho × botão): marca "capturando" (vale 6 min, caso uma busca morra no meio)
  if (!lock.tryLock(30000)) return 'ocupado';
  try { var em = +pr.getProperty('NFE_CAPTURANDO') || 0; if (Date.now() - em < 360000) return 'ocupado'; pr.setProperty('NFE_CAPTURANDO', String(Date.now())); }
  finally { lock.releaseLock(); }
  var res = [], erros = [], parcial = false;
  var passo = function(fn){ if (!lock.tryLock(30000)) throw new Error('planilha ocupada'); try { return fn(); } finally { lock.releaseLock(); } };
  var fimTempo = function(){ if (Date.now() - t0 > maxMs){ parcial = true; return true; } return false; };
  _NFE_MEMO_ = {};
  try {
    var cfg = nfeConfig_(); if (!cfg.pasta){ _nfeCapturaSalva_(res, ['NF-e não configurada (rode setupNfe)']); return 'NF-e não configurada (rode setupNfe)'; }
    var mexeu = 0; try { passo(function(){ mexeu = (nfeRepararChaves_() || 0) + (nfeConsertaStatusVazio_() || 0) + (nfeReavaliarIgnoradas_() || 0) + (nfeReavaliarVendas_() || 0) + (nfeMarcaArmazemRecebidas_() || 0); }); } catch (e){ erros.push('conserto das chaves: ' + e); }   // v347: notas de armazém recebidas como compra ganham ⚠
    // pasta primeiro (é o que a pessoa acabou de pôr lá); depois o Gmail
    var p = nfePastas_(cfg), it = p.entrada.getFiles(), permFalta = false, feitos = _nfeFeitos_(), feitosMudou = false;
    while (it.hasNext() && !fimTempo()){ var f = it.next(), fid = '', fnome = '';
      try { fid = f.getId(); fnome = S(f.getName()); } catch (e) { fid = ''; }
      if (fid && feitos[fid]) continue;   // v306: já lido, só não deu para tirar da Entrada (arquivo de outra conta) — não lê de novo
      var passoAtual = 'ler';
      try {
        var bs = _nfeBlobs(f.getBlob()), ok = bs.length > 0;
        if (!bs.length){ if (/\.pdf$/i.test(fnome)){ passoAtual = 'ler o PDF'; var rp = nfeLerPdf_(f, passo); rp.arq = fnome; res.push(rp); ok = rp.status !== 'rejeitada'; }   // v346: DANFE em PDF
          else res.push({ status:'rejeitada', arq:fnome, motivo:'não é arquivo .xml, .zip nem .pdf' }); }
        passoAtual = 'gravar';
        bs.forEach(function(b){ var r = passo(function(){ return processarXmlNfe(_blobTxt(b), 'pasta'); }); r.arq = fnome; res.push(r); if (r.status === 'rejeitada') ok = false; });
        passoAtual = 'tirar da Entrada';
        var falhaTira = _nfeTiraDaEntrada_(f, ok ? null : p.rejeitados, p);   // processado: a cópia padronizada está em NFe/XML/AAAA-MM
        if (falhaTira){ if (fid){ feitos[fid] = Date.now(); feitosMudou = true; }
          erros.push('arquivo "' + fnome + '": a nota FOI lida, mas não deu para tirar o arquivo da NFe/Entrada (' + falhaTira + '). Ele é de outra conta do Google: apague-o à mão no Drive. Não será lido de novo.'); }
      } catch (e){ var em = String(e);
        if (/permission|permiss/i.test(em) && !/Access denied/i.test(em)){ permFalta = true; var sobra = 1; while (it.hasNext()){ it.next(); sobra++; }   // v304: um aviso só, e para (todos iam falhar igual)
          erros.push('SEM PERMISSÃO no Drive (' + sobra + ' arquivo(s) esperando na NFe/Entrada): ' + em); break; }
        erros.push('arquivo "' + fnome + '": não consegui ' + passoAtual + ' — ' + em); } }   // fica na Entrada: tenta de novo na próxima
    // v344: pastas extras (só leitura): a pasta do ano onde o e-mail salva os anexos, por exemplo
    var ex = null; if (cfg.extra.length && !fimTempo() && !permFalta) try { ex = nfeLerPastasExtra_(cfg, passo, res, erros, fimTempo, feitos); if (ex.mudou) feitosMudou = true; if (ex.out.parcial) parcial = true; } catch (e){ erros.push('pasta extra: ' + e); }
    if (feitosMudou) _nfeFeitosSalva_(feitos);
    // v279: XML das NFAs emitidas pela balança (Pesagem v2) — entram como venda do produtor
    if (!fimTempo()) try { capturarNfaPesagem_(passo, res, fimTempo); } catch (e){ erros.push('balança: ' + e); }
    // e-mail DESLIGADO por padrão: as notas entram só pela pasta NFe/Entrada (a pessoa alimenta à mão).
    // Para voltar a ler o Gmail: na CONFIG NFE, linha "LER E-MAIL" = SIM.
    if (cfg.email && !fimTempo() && !permFalta) try {
      var label = GmailApp.getUserLabelByName(NFE_LABEL) || GmailApp.createLabel(NFE_LABEL);
      var ths = GmailApp.search('has:attachment (filename:xml OR filename:zip) newer_than:7d -label:' + NFE_LABEL, 0, 50);
      for (var i = 0; i < ths.length; i++){ var th = ths[i]; if (fimTempo()) break;
        try {
          th.getMessages().forEach(function(m){ m.getAttachments().forEach(function(a){ _nfeBlobs(a).forEach(function(b){
            var r = passo(function(){ return processarXmlNfe(_blobTxt(b), 'e-mail'); }); r.arq = S(b.getName()); res.push(r); }); }); });
          th.addLabel(label);
        } catch (e){ erros.push('e-mail "' + S(th.getFirstMessageSubject()).slice(0,60) + '": ' + e); } }
    } catch (e){ erros.push('Gmail: ' + e); }
    // v290: classificação automática com IA das notas que acabaram de entrar (fora da trava: é chamada de rede)
    if (iaChave_()) res.forEach(function(r){ if (r.status !== 'nova' || !r.chave || fimTempo()) return; try { nfeIaClassificar_(r.chave); } catch (e){ erros.push('IA ' + r.chave.slice(-6) + ': ' + e); }
      if (cfg.auto) try { var aa = passo(function(){ return nfeAutoAprova_(r.chave); }); r.auto = aa.ok ? 'sim' : S(aa.motivo); } catch (e2){ erros.push('auto ' + r.chave.slice(-6) + ': ' + e2); } });   // v348: nota de rotina aprova sozinha
  } finally {
    _NFE_MEMO_ = null;
    _nfeCapturaSalva_(res, erros, parcial, ex && ex.out);
    try { pr.deleteProperty('NFE_CAPTURANDO'); } catch (e) {}
    if (res.length || mexeu) cacheClearAppKeys_(NFE_KEYS_); }   // NF-e: só as chaves de NF-e/estoque do cache, e só se algo mudou
  // gatilho: aproveita e deixa a leitura da planilha pronta no cache → quem abrir o app não espera
  if (gatilho && Date.now() - t0 < 180000 && (res.length || mexeu)) try { currentJson(); } catch (e) {}   // v431: sem novidade, o cache continua válido
  return res;
}
function _nfeCapturaSalva_(res, erros, parcial, extra){
  try {
    var c = { em:Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"), lidas:res.length, novas:0, repetidas:0, ignoradas:0, rejeitadas:[], erros:(erros || []).slice(0,10), parcial:!!parcial, extra:extra ? { pastas:extra.pastas, xml:extra.xml, novas:extra.novas } : null };   // v344
    res.forEach(function(r){ if (r.status === 'nova' || r.status === 'casada') c.novas++; else if (r.status === 'duplicada') c.repetidas++;
      else if (r.status === 'ignorada') c.ignoradas++; else if (r.status === 'rejeitada') c.rejeitadas.push((r.arq ? r.arq + ': ' : '') + (r.motivo || '')); });
    c.totRej = c.rejeitadas.length; c.totErr = (erros || []).length; c.rejeitadas = c.rejeitadas.slice(0,20);   // v304: totais (a lista mostrada é um recorte)
    var pr = PropertiesService.getScriptProperties();
    pr.setProperty('NFE_CAPTURA', JSON.stringify(c));
    // histórico dos últimos 30 arquivos lidos (não some quando a busca seguinte não acha nada)
    if (res.length){ var h = nfeCapturaHist_();
      h = _nfeHistJunta_(h, res.map(function(r){ return { em:c.em, arq:S(r.arq).slice(0,120), status:r.status, motivo:S(r.motivo).slice(0,200), chave:S(r.chave), dest:S(r.dest) }; }));   // v444
      pr.setProperty('NFE_CAPTURA_HIST', JSON.stringify(h)); }
  } catch (e) {}
}
function nfeCapturaInfo_(){ try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NFE_CAPTURA') || 'null'); } catch (e) { return null; } }
// v444: junta os registros novos ao histórico SEM inundar: a mesma nota lida de novo (repetida) só soma "vezes" no registro que já existe
// (uma automação que recopia o mesmo XML a cada hora empurrava para fora do histórico o registro original — o "ignorada" com o CPF e o botão de cadastrar)
function _nfeHistJunta_(h, novos){
  h = (h || []).slice(); (novos || []).forEach(function(r){
    var k = -1; if (r.status === 'duplicada' && r.chave){ for (var i = 0; i < h.length; i++) if (h[i].chave === r.chave && (h[i].status === 'duplicada' || h[i].status === 'ignorada' || h[i].status === 'nova' || h[i].status === 'casada')){ k = i; break; } }
    if (k >= 0){ var e = h[k]; e.vezes = (+e.vezes || 1) + 1; e.ultima = r.em; if (!e.motivo && r.motivo) e.motivo = r.motivo; h.splice(k, 1); h.unshift(e); }
    else h.unshift(r); });
  return h.slice(0, 30);
}
// v306: tirar o arquivo da NFe/Entrada depois de lido. Arquivo de OUTRA conta do Google não pode ir para a lixeira
// pelo dono da pasta ("Access denied: DriveApp"): tenta mover (Rejeitados / Lidos) e, por fim, só desligar da pasta.
// Devolve '' quando conseguiu, ou o erro resumido.
function _nfeTiraDaEntrada_(f, destinoRej, p){
  var erro = '';
  if (!destinoRej){ try { f.setTrashed(true); return ''; } catch (e) { erro = String(e); } }
  try { f.moveTo(destinoRej || _pasta(p.raiz, 'Lidos')); return ''; } catch (e) { erro = erro || String(e); }
  try { p.entrada.removeFile(f); return ''; } catch (e) { erro = erro || String(e); }
  return erro.replace(/^(Error|Exception):\s*/g, '').replace(/^(Error|Exception):\s*/g, '').replace(/\s+/g, ' ').slice(0, 120); }
function _nfeFeitos_(){ try { var m = JSON.parse(PropertiesService.getScriptProperties().getProperty('NFE_ARQ_FEITOS') || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; } }
// v344: guarda só os 150 mais recentes, com a hora em segundos — uma propriedade não pode passar de 9 KB (com 300 ids passava e a gravação falhava em silêncio)
function _nfeFeitosSalva_(m){ try { var ks = Object.keys(m); ks.forEach(function(k){ if (m[k] > 1e11) m[k] = Math.round(m[k] / 1000); }); if (ks.length > 150){ ks.sort(function(a, b){ return m[a] - m[b]; }); ks.slice(0, ks.length - 150).forEach(function(k){ delete m[k]; }); }
  PropertiesService.getScriptProperties().setProperty('NFE_ARQ_FEITOS', JSON.stringify(m)); } catch (e) {} }
// v344: pastas EXTRAS só de leitura (ex.: "2026" → "11" → "Geral" → "Notas Fiscais", onde a automação do e-mail salva os anexos).
// Nunca move nem apaga: o arquivo lido entra em NFE_ARQ_FEITOS; nota repetida cai como "duplicada" pela chave de qualquer jeito.
// Desce em todas as subpastas (v442) e lê só os .xml/.zip/.pdf alterados nos últimos PASTA EXTRA DIAS (limite de 150 pastas por busca). "Varrer tudo" (nfeVarrer_) ignora o prazo.
function nfeLerPastasExtra_(cfg, passo, res, erros, fimTempo, feitos){
  var out = { pastas:0, xml:0, novas:0, parcial:false }, mudou = false;
  var dias = cfg.extraDias > 0 ? cfg.extraDias : 60, corte = Date.now() - dias * 86400000, fila = [];
  cfg.extra.forEach(function(id){ try { fila.push({ f:DriveApp.getFolderById(id), d:0 }); } catch (e){ erros.push('pasta extra ' + id.slice(0, 8) + '…: sem acesso — compartilhe a pasta com a conta desta planilha (como leitor) e confira o ID na CONFIG NFE'); } });
  while (fila.length && out.pastas < 150 && !fimTempo()){ var it = fila.shift(), f = it.f; out.pastas++;
    try {
      var fs = f.getFiles();
      while (fs.hasNext() && !fimTempo()){ var a = fs.next(), nome = S(a.getName()), fid = S(a.getId());
        if (!/\.(xml|zip|pdf)$/i.test(nome) || feitos[fid]) continue;
        if (a.getLastUpdated().getTime() < corte) continue;
        out.xml++;
        try { if (/\.pdf$/i.test(nome)){ var rp = nfeLerPdf_(a, passo); rp.arq = nome; res.push(rp); if (rp.status === 'nova') out.novas++; }   // v346: DANFE em PDF (só lê; o arquivo fica)
          else _nfeBlobs(a.getBlob()).forEach(function(b){ var r = passo(function(){ return processarXmlNfe(_blobTxt(b), 'pasta extra'); }); r.arq = nome; res.push(r); if (r.status === 'nova' || r.status === 'casada') out.novas++; }); }
        catch (e){ erros.push('pasta extra, arquivo "' + nome + '": ' + e); continue; }   // fica para a próxima busca
        feitos[fid] = Math.round(Date.now() / 1000); mudou = true; }
      // v442: desce em TODAS as subpastas (antes só nas criadas/alteradas no prazo — a data da pasta não muda quando um arquivo entra nela, e os XML ficavam de fora). O prazo vale só para os arquivos.
      if (it.d < 6){ var sub = f.getFolders(); while (sub.hasNext()) fila.push({ f:sub.next(), d:it.d + 1 }); }
    } catch (e){ erros.push('pasta extra "' + S(f.getName()) + '": ' + e); } }
  if (fila.length || fimTempo()) out.parcial = true;
  return { out:out, mudou:mudou };
}
function nfeCapturaHist_(){ try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NFE_CAPTURA_HIST') || '[]'); } catch (e) { return []; } }
// ===== v442: pasta de XML sem buracos — varredura completa, diagnóstico por arquivo, gatilho, reler rejeitado =====
// Gatilho de 15 min existe? (o app avisa e oferece "Recriar" quando sumiu — acontece ao trocar o dono do script ou apagar sem querer)
function nfeGatilhoOk_(){ try { return ScriptApp.getProjectTriggers().some(function(g){ return g.getHandlerFunction() === 'capturarNfe'; }); } catch (e) { return null; } }
function nfeGatilhoRecriar_(){
  var n = 0; ScriptApp.getProjectTriggers().forEach(function(g){ if (g.getHandlerFunction() === 'capturarNfe'){ ScriptApp.deleteTrigger(g); n++; } });
  ScriptApp.newTrigger('capturarNfe').timeBased().everyMinutes(15).create();
  return { ok:true, gatilho:true, apagados:n };
}
// saúde da pasta num resumo pequeno (vai no nfe_resumo → sino do app sem precisar abrir Notas)
function nfePastaSaude_(){
  var c = nfeCapturaInfo_(), v = nfeVarreInfo_(), out = { rej:0, err:0, parcial:false, min:null, gatilho:nfeGatilhoOk_(), varrendo:!!(v && !v.fim), em:c ? c.em : '' };
  if (c){ out.rej = +c.totRej || (c.rejeitadas || []).length; out.err = +c.totErr || (c.erros || []).length; out.parcial = !!c.parcial;
    var d = new Date(String(c.em).replace(' ', 'T')); if (!isNaN(d)) out.min = Math.round((Date.now() - d.getTime()) / 60000); }
  // v444: o que está na NFe/Entrada agora — esperando (nunca lido) ou preso (lido, mas a planilha não conseguiu tirar: arquivo de outra conta)
  var en = nfeEntradaSaude_(); out.fila = en.fila; out.presos = en.presos; out.filaMin = en.filaMin;
  try { var s = sh(NFE_IDX_SHEET); if (s && s.getLastRow() >= 2){ var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), cS = t.col('STATUS'), cO = t.col('OBS'), cE = t.col('CNPJ EMITENTE'), lo = Math.min(cS, cO, cE), hi = Math.max(cS, cO, cE), nf = 0, docs = {}, prods = nfeConfig_().produtores;
    s.getRange(2, lo + 1, s.getLastRow() - 1, hi - lo + 1).getValues().forEach(function(r){ if (S(r[cS - lo]).toUpperCase() === 'IGNORADA' && /fora da lista/.test(S(r[cO - lo])) && prods.indexOf(_doc_(r[cE - lo])) < 0){ nf++; var m = S(r[cO - lo]).match(/destinat[áa]rio (\d{11,14})/); if (m) docs[m[1]] = 1; } });
    out.fora = nf; out.foraDocs = Object.keys(docs).length; } } catch (e) {}
  return out;
}
// v445: a NFe/Entrada agora — fila (nunca lidos), presos (lidos e não saíram), idade do mais antigo da fila; vai em nfe_lista.entrada e no nfe_resumo
function nfeEntradaSaude_(){ var out = { fila:0, presos:0, filaMin:0, total:0 };
  try { var cfg = nfeConfig_(); if (!cfg.pasta) return out; var p = nfePastas_(cfg), fs = p.entrada.getFiles(), feitos = _nfeFeitos_(), maisVelho = 0, n = 0;
    while (fs.hasNext() && n++ < 300){ var a = fs.next(); if (!/\.(xml|zip|pdf)$/i.test(S(a.getName()))) continue; out.total++;
      if (feitos[a.getId()]) out.presos++; else { out.fila++; var idade = Date.now() - a.getDateCreated().getTime(); if (idade > maisVelho) maisVelho = idade; } }
    out.filaMin = Math.round(maisVelho / 60000); out.id = p.entrada.getId(); } catch (e) { out.erro = String(e).slice(0, 120); }
  return out; }
function nfeVarreInfo_(){ try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NFE_VARRE') || 'null'); } catch (e) { return null; } }
// VARRER TUDO: lê as pastas extras INTEIRAS (todas as subpastas, sem prazo, inclusive arquivos já lidos) em pedaços de maxMs,
// guardando o ponto onde parou em NFE_VARRE {fila:[{id,d}], ...}. Nota repetida cai como "duplicada" pela chave: reler nunca duplica.
// PDF fica de fora (cada DANFE custa uma chamada de IA; a busca normal continua lendo os PDFs recentes).
function nfeVarrer_(maxMs, reiniciar){
  maxMs = +maxMs || 40000; var t0 = Date.now(), pr = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok:false, erro:'ocupado' };
  try { var em = +pr.getProperty('NFE_CAPTURANDO') || 0; if (Date.now() - em < 360000) return { ok:false, erro:'ocupado' }; pr.setProperty('NFE_CAPTURANDO', String(Date.now())); }
  finally { lock.releaseLock(); }
  var passo = function(fn){ if (!lock.tryLock(30000)) throw new Error('planilha ocupada'); try { return fn(); } finally { lock.releaseLock(); } };
  var fimTempo = function(){ return Date.now() - t0 > maxMs; };
  _NFE_MEMO_ = {}; var v = reiniciar ? null : nfeVarreInfo_(), res = [], erros = [];
  try {
    var cfg = nfeConfig_(); if (!cfg.pasta) return { ok:false, erro:'NF-e não configurada (rode setupNfe)' };
    if (!v || v.fim || !v.fila){ v = { em:Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"), fila:cfg.extra.map(function(id){ return { id:id, d:0 }; }), pastas:0, xml:0, novas:0, rep:0, ign:0, rej:0, err:0, fim:false, rodadas:0 };
      if (!cfg.extra.length){ v.fim = true; v.aviso = 'nenhuma PASTA EXTRA na CONFIG NFE — a NFe/Entrada já é lida inteira a cada busca'; } }
    v.rodadas++; var feitos = _nfeFeitos_(), mudou = false;
    while (v.fila.length && !fimTempo()){ var it = v.fila[0], f;
      try { f = DriveApp.getFolderById(it.id); } catch (e){ erros.push('pasta ' + it.id.slice(0, 8) + '…: sem acesso'); v.fila.shift(); v.err++; continue; }
      var sub = [];
      try {
        if (!it.arqs){   // 1ª passada nesta pasta: lista os arquivos (ids) para poder continuar no meio se o tempo acabar
          var fs = f.getFiles(), ids = []; while (fs.hasNext()){ var a0 = fs.next(); if (/\.(xml|zip)$/i.test(S(a0.getName()))) ids.push(a0.getId()); }
          it.arqs = ids; it.nome = S(f.getName()).slice(0, 40); v.pastas++;
          if (it.d < 6){ var sf = f.getFolders(); while (sf.hasNext()) sub.push({ id:sf.next().getId(), d:it.d + 1 }); } }
        while (it.arqs.length && !fimTempo()){ var fid = it.arqs[0], a; v.xml++;
          try { a = DriveApp.getFileById(fid); var nome = S(a.getName());
            _nfeBlobs(a.getBlob()).forEach(function(b){ var r = passo(function(){ return processarXmlNfe(_blobTxt(b), 'varredura'); }); r.arq = nome; res.push(r);
              if (r.status === 'nova' || r.status === 'casada') v.novas++; else if (r.status === 'duplicada') v.rep++; else if (r.status === 'ignorada') v.ign++; else if (r.status === 'rejeitada') v.rej++; });
            feitos[fid] = Math.round(Date.now() / 1000); mudou = true; }
          catch (e){ v.err++; erros.push('arquivo ' + (a ? S(a.getName()) : fid.slice(0, 8)) + ': ' + String(e).slice(0, 120)); }
          it.arqs.shift(); }
        if (it.arqs.length) break;   // tempo acabou no meio desta pasta: continua dela na próxima rodada
        v.fila.shift(); if (sub.length) v.fila = v.fila.concat(sub);
      } catch (e){ erros.push('pasta "' + S(f.getName()) + '": ' + String(e).slice(0, 120)); v.fila.shift(); v.err++; } }
    if (mudou) _nfeFeitosSalva_(feitos);
    v.fim = !v.fila.length; v.ult = Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"); v.erros = (v.erros || []).concat(erros).slice(-10);
    v.restam = v.fila.reduce(function(n, x){ return n + (x.arqs ? x.arqs.length : 0); }, 0);
    if (v.fila.length > 300) v.fila = v.fila.slice(0, 300);   // a propriedade não pode passar de 9 KB
    pr.setProperty('NFE_VARRE', JSON.stringify(v));
    if (res.length){ var h = _nfeHistJunta_(nfeCapturaHist_(), res.map(function(r){ return { em:v.ult, arq:S(r.arq).slice(0, 120), status:r.status, motivo:S(r.motivo).slice(0, 200), chave:S(r.chave), dest:S(r.dest), varre:1 }; })); pr.setProperty('NFE_CAPTURA_HIST', JSON.stringify(h)); }
    return { ok:true, varre:v };
  } finally { _NFE_MEMO_ = null; try { pr.deleteProperty('NFE_CAPTURANDO'); } catch (e) {} if (res.length) cacheClearAppKeys_(NFE_KEYS_); }
}
// LER UM arquivo (pelo id do Drive) sem mover — para o "Ler agora" do diagnóstico
function nfeLerArquivo_(id){
  var lock = LockService.getScriptLock(), passo = function(fn){ if (!lock.tryLock(30000)) throw new Error('planilha ocupada'); try { return fn(); } finally { lock.releaseLock(); } };
  _NFE_MEMO_ = {}; try {
    var a = DriveApp.getFileById(S(id)), nome = S(a.getName()), res = [];
    if (/\.pdf$/i.test(nome)){ var rp = nfeLerPdf_(a, passo); rp.arq = nome; res.push(rp); }
    else _nfeBlobs(a.getBlob()).forEach(function(b){ var r = passo(function(){ return processarXmlNfe(_blobTxt(b), 'diagnóstico'); }); r.arq = nome; res.push(r); });
    if (!res.length) res.push({ status:'rejeitada', arq:nome, motivo:'não é arquivo .xml, .zip nem .pdf' });
    var feitos = _nfeFeitos_(); feitos[S(id)] = Math.round(Date.now() / 1000); _nfeFeitosSalva_(feitos);
    var h = _nfeHistJunta_(nfeCapturaHist_(), res.map(function(r){ return { em:Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"), arq:nome.slice(0, 120), status:r.status, motivo:S(r.motivo).slice(0, 200), chave:S(r.chave), dest:S(r.dest) }; }));
    PropertiesService.getScriptProperties().setProperty('NFE_CAPTURA_HIST', JSON.stringify(h));
    if (res.some(function(r){ return r.status === 'nova' || r.status === 'casada' || r.status === 'cancelada'; })) cacheClearAppKeys_(NFE_KEYS_);
    return { ok:true, resultados:res };
  } catch (e){ return { ok:false, erro:String(e).slice(0, 200) }; } finally { _NFE_MEMO_ = null; }
}
// RELER um rejeitado: o arquivo volta de NFe/Rejeitados (ou Lidos) para NFe/Entrada e sai da lista de "já lidos" — a próxima busca lê de novo
function nfeRelerArquivo_(id){
  _NFE_MEMO_ = {}; try {
    var cfg = nfeConfig_(); if (!cfg.pasta) return { ok:false, erro:'NF-e não configurada' };
    var p = nfePastas_(cfg), a = DriveApp.getFileById(S(id)), pais = a.getParents(), dentro = false, lidos = null;
    try { var itL = p.raiz.getFoldersByName('Lidos'); lidos = itL.hasNext() ? itL.next().getId() : null; } catch (e) {}
    while (pais.hasNext()){ var pid = pais.next().getId(); if (pid === p.rejeitados.getId() || pid === lidos || pid === p.entrada.getId()) dentro = true; }
    if (!dentro) return { ok:false, erro:'só arquivos da NFe/Rejeitados (ou Lidos) podem ser relidos' };
    try { a.moveTo(p.entrada); } catch (e){ return { ok:false, erro:'não deu para mover para a NFe/Entrada: ' + String(e).slice(0, 120) }; }
    var feitos = _nfeFeitos_(); if (feitos[S(id)]){ delete feitos[S(id)]; _nfeFeitosSalva_(feitos); }
    return { ok:true, arq:S(a.getName()) };
  } catch (e){ return { ok:false, erro:String(e).slice(0, 200) }; } finally { _NFE_MEMO_ = null; }
}
// DIAGNÓSTICO: cada arquivo das pastas (Entrada, Rejeitados, extras) e o que aconteceu com ele
// — pela chave no nome (44 dígitos) na NFE RECEBIDAS, pelo histórico de leitura (nome do arquivo) ou pela lista de "já lidos".
function nfeDiag_(maxMs){
  maxMs = +maxMs || 35000; var t0 = Date.now(); _NFE_MEMO_ = {};
  try {
    var cfg = nfeConfig_(); if (!cfg.pasta) return { ok:false, erro:'NF-e não configurada (rode setupNfe)' };
    var p = nfePastas_(cfg), feitos = _nfeFeitos_(), hist = nfeCapturaHist_(), dias = cfg.extraDias > 0 ? cfg.extraDias : 60, corte = Date.now() - dias * 86400000;
    var porChave = {}; try { var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), last = t.s.getLastRow();
      if (last >= 2){ var cC = t.col('CHAVE') + 1, cS = t.col('STATUS') + 1, cO = t.col('OBS') + 1, lo = Math.min(cC, cS, cO), hi = Math.max(cC, cS, cO);
        t.s.getRange(2, lo, last - 1, hi - lo + 1).getValues().forEach(function(r){ var ch = S(r[cC - lo]); if (/^\d{44}$/.test(ch)) porChave[ch] = { st:S(r[cS - lo]).toUpperCase(), obs:S(r[cO - lo]).slice(0, 120) }; }); } } catch (e) {}
    var porArq = {}; hist.forEach(function(h){ if (h.arq && !porArq[h.arq]) porArq[h.arq] = h; });
    var arqs = [], pastas = [], fila = [{ f:p.entrada, nome:'Entrada', tipo:'entrada', d:0 }, { f:p.rejeitados, nome:'Rejeitados', tipo:'rejeitados', d:0 }];
    try { var itL = p.raiz.getFoldersByName('Lidos'); if (itL.hasNext()) fila.push({ f:itL.next(), nome:'Lidos', tipo:'lidos', d:0 }); } catch (e) {}
    cfg.extra.forEach(function(id){ try { var f = DriveApp.getFolderById(id); fila.push({ f:f, nome:S(f.getName()), tipo:'extra', d:0 }); } catch (e){ pastas.push({ nome:id.slice(0, 8) + '…', tipo:'extra', n:0, erro:'sem acesso' }); } });
    var nPastas = 0, cortado = false;
    while (fila.length && nPastas < 120 && arqs.length < 600 && Date.now() - t0 < maxMs){ var it = fila.shift(), f = it.f; nPastas++; var n = 0;
      try { var fs = f.getFiles();
        while (fs.hasNext() && arqs.length < 600){ var a = fs.next(), nome = S(a.getName()); if (!/\.(xml|zip|pdf)$/i.test(nome)) continue; n++;
          var id = a.getId(), mod = a.getLastUpdated().getTime(), m = nome.match(/\d{44}/), ch = m ? m[0] : '', reg = ch ? porChave[ch] : null, h = porArq[nome] || null, st, mot = '';
          if (reg){ st = reg.st.toLowerCase(); mot = reg.st === 'IGNORADA' || reg.st === 'CANCELADA' ? reg.obs : ''; }
          else if (h){ st = h.status; mot = h.motivo || ''; }
          else if (it.tipo === 'rejeitados') st = 'rejeitada';
          else if (feitos[id] && it.tipo === 'entrada'){ st = 'presa'; mot = 'já foi lida, mas a planilha não conseguiu tirar o arquivo da Entrada (é de outra conta do Google): apague-o à mão no Drive'; }   // v444
          else if (feitos[id]) st = 'lida';
          else if (it.tipo === 'extra' && mod < corte) { st = 'fora do prazo'; mot = 'arquivo com mais de ' + dias + ' dias: a busca normal não lê — use Varrer tudo ou Ler agora'; }
          else st = it.tipo === 'entrada' ? 'na fila' : 'não lida';
          var mdest = (st === 'ignorada') ? (mot.match(/destinat[áa]rio (\d{11,14})/) || (h && h.dest ? [0, h.dest] : null)) : null;   // v444: CPF/CNPJ fora da lista → botão "cadastrar como produtor"
          arqs.push({ id:id, n:nome.slice(0, 90), p:it.nome.slice(0, 60), tipo:it.tipo, m:Utilities.formatDate(new Date(mod), tz_(), "yyyy-MM-dd'T'HH:mm"), st:st, mot:mot.slice(0, 160), ch:ch, dest:mdest ? mdest[1] : '', lido:feitos[id] ? Utilities.formatDate(new Date(feitos[id] * 1000), tz_(), "yyyy-MM-dd'T'HH:mm") : '' }); }
        if (it.tipo === 'extra' && it.d < 6){ var sub = f.getFolders(); while (sub.hasNext()){ var sf = sub.next(); fila.push({ f:sf, nome:(it.nome + '/' + S(sf.getName())).slice(-60), tipo:'extra', d:it.d + 1 }); } }
        pastas.push({ nome:it.nome, tipo:it.tipo, n:n, id:f.getId() });
      } catch (e){ pastas.push({ nome:it.nome, tipo:it.tipo, n:n, erro:String(e).slice(0, 100) }); } }
    if (fila.length || arqs.length >= 600) cortado = true;
    arqs.sort(function(a, b){ return a.m < b.m ? 1 : a.m > b.m ? -1 : 0; });
    return { ok:true, arquivos:arqs.slice(0, 400), pastas:pastas, cortado:cortado, dias:dias, feitos:Object.keys(feitos).length, gatilho:nfeGatilhoOk_(), varre:nfeVarreInfo_(), captura:nfeCapturaInfo_(), produtores:cfg.produtores, extra:cfg.extra.length };
  } catch (e){ return { ok:false, erro:String(e).slice(0, 200) }; } finally { _NFE_MEMO_ = null; }
}
// nota IGNORADA (ex.: destinatário fora da lista PRODUTOR) volta para "A CLASSIFICAR" pelo app
function nfeReabrir_(r){
  try { nfeRepararChaves_(); } catch (e) {}
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, S(r && r.chave)); if (!row) return { rows:0, erro:'nota não encontrada' };
  var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase();
  var recebida = st === 'RECEBIDA' || st === 'RECEBIDA SEM XML';
  var podeForcar = r && r.forcar && (st === 'EM TRÂNSITO' || st === 'A ENTREGAR' || (recebida && r.recebida));   // v309: classificada errada antes de chegar · v319: recebida por engano (desfazer recebimento)
  if (st !== 'IGNORADA' && !podeForcar) return { rows:0, erro:'a nota está ' + (st || 'sem status') + ' — só IGNORADA, EM TRÂNSITO ou A ENTREGAR podem ser reabertas' + (recebida ? ' (recebida: use "Desfazer recebimento")' : '') };
  var obs = S(t.s.getRange(row, t.col('OBS') + 1).getValue()), chave = S(r.chave);
  if (podeForcar){   // desfaz o que a classificação criou: itens, títulos em aberto, apropriações, entrada no razão, contrato · v319: compra do COMPRAS APP, tanque, recebimento
    try { var ti = sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS), s = ti.s, last = s.getLastRow(); if (last >= 2){ var v = s.getRange(2, ti.col('CHAVE') + 1, last - 1, 1).getValues(), apagar = []; for (var i = 0; i < v.length; i++) if (S(v[i][0]) === chave) apagar.push(i + 2); _delLinhas_(s, apagar); } } catch (e) {}
    try { finCancelaTitulos_(chave, recebida ? 'recebimento desfeito no app' : 'nota reaberta'); } catch (e) {}
    try { if (sh(MANUT_SHEET)) manutGrava_(chave, [], {}); } catch (e) {}
    try { var cm = readMapApp('COMPRAS APP'); if (cm && cm[chave] && !cm[chave].del) writeCompraApp({ id:chave, del:true, itens:[], _u:Date.now() }); } catch (e) { Logger.log('compra ' + chave + ': ' + e); }   // v319: apaga a compra (e o razão pela etiqueta)
    try { movDeleteBySources_([chave]); } catch (e) {}
    try { abastDaNotaApaga_(chave); } catch (e) {}   // v319: diesel/Arla que esta nota pôs no tanque
    var ref = S(t.s.getRange(row, t.col('CHAVE REFERENCIADA') + 1).getValue());
    var vals = { 'STATUS':'A CLASSIFICAR', 'OBS':(recebida ? 'recebimento desfeito no app (estava ' : 'reaberta no app (estava ') + st.toLowerCase() + ')' + (obs ? ' · antes: ' + obs : '') };
    if (recebida){ vals['RECEBIDA EM'] = ''; vals['RECEBIDA POR'] = ''; }
    // v319: relê o XML — depósito, retorno de depósito ou estorno já ficam IGNORADAS com o motivo (e ligadas à nota de venda)
    var fid = S(t.s.getRange(row, t.col('FILE ID') + 1).getValue()), out = { rows:1, status:'A CLASSIFICAR', obs:vals['OBS'] };
    if (fid) try { var nx = nfeLerGs_(_blobTxt(DriveApp.getFileById(fid).getBlob()));
      if (nx && !nx.erro){ var novo = nx.tipo || 'OUTRA'; vals['TIPO'] = novo;
        if (NFE_TIPO_NOTA_IGN_[novo]){ vals['STATUS'] = 'IGNORADA'; vals['OBS'] = nfeAutoIgnora_(nx);
          if (novo === 'ESTORNO') try { nfeMarcaEstornada_(t, nx); } catch (e5) {} else try { var lg = nfeArmazemLiga_(t, nx); if (lg) vals['CHAVE REFERENCIADA'] = lg; } catch (e6) {} }
        out.status = vals['STATUS']; out.obs = vals['OBS']; out.tipo = novo; } } catch (e) { Logger.log('reler ' + chave + ': ' + e); }
    _setCells_(t, row, vals);
    try { if (st === 'A ENTREGAR') _atualizaContrato_(chave); else if (ref) _atualizaContrato_(ref); } catch (e) {}
    return out; }
  _setCells_(t, row, { 'STATUS':'A CLASSIFICAR', 'OBS':'reaberta no app' + (obs ? ' (antes: ' + obs + ')' : '') });
  return { rows:1 };
}
// ---- endpoints (todos exigem o token da CONFIG NFE) ----
// conserto rápido antes de ler (lista / Receber nota) — só se a planilha estiver livre (não briga com a captura)
// v447: linha da NFE RECEBIDAS com chave e XML (FILE ID) mas STATUS em branco não aparece em lugar nenhum do app.
// Recupera: IGNORADA se o destinatário está fora da lista PRODUTOR (ou é nota de saída do produtor), senão A CLASSIFICAR.
function nfeConsertaStatusVazio_(){
  var s = sh(NFE_IDX_SHEET); if (!s || s.getLastRow() < 2) return 0;
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), v = s.getRange(2, 1, s.getLastRow() - 1, t.ncol).getValues(), prods = nfeConfig_().produtores, n = 0;
  v.forEach(function(r, i){ var ch = S(r[t.col('CHAVE')]), st = S(r[t.col('STATUS')]), fid = S(r[t.col('FILE ID')]); if (st || !fid || !/^\d{44}$/.test(ch)) return;
    var dest = _doc_(r[t.col('PRODUTOR')]), emit = _doc_(r[t.col('CNPJ EMITENTE')]), obs = S(r[t.col('OBS')]).replace(/^cancelamento recebido antes da nota\s*·?\s*/, '');
    var emitProd = prods.indexOf(emit) >= 0, fora = prods.length && prods.indexOf(dest) < 0 && !emitProd, saida = emitProd && prods.indexOf(dest) < 0;
    var vals = { 'STATUS':(fora || saida) ? 'IGNORADA' : 'A CLASSIFICAR', 'OBS':(saida ? 'nota de saída emitida pelo produtor para ' + dest + ' — não é compra, nada entra' : fora ? 'destinatário ' + dest + ' fora da lista de produtores (CONFIG NFE)' : 'status recuperado (estava em branco) — conferir') + (obs ? ' · antes: ' + obs : '') };
    _setCells_(t, i + 2, vals); n++; });
  return n;
}
function _nfeConsertoLeve_(){
  var c = CacheService.getScriptCache(); try { if (c.get('nfe_conserto')) return; c.put('nfe_conserto', '1', 600); } catch (e) {}
  var lk = LockService.getScriptLock(); if (!lk.tryLock(3000)) return;
  try { nfeRepararChaves_(); nfeConsertaStatusVazio_(); nfeReavaliarIgnoradas_(); cacheClearAppKeys_(NFE_KEYS_); } catch (e) {} finally { lk.releaseLock(); }   // mexeu em STATUS → resumo/estados saem do cache · v447: status em branco
}
function nfeLista_(status){
  _nfeConsertoLeve_();
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), s = t.s, last = s.getLastRow(), out = [], alertas = [], cont = {}, ign = [], auto = [], cfgA = nfeConfig_(), fora = {};
  var quer = S(status || 'A CLASSIFICAR').toUpperCase().split(',').map(S), lim7 = Date.now() - 7 * 864e5;
  if (last >= 2) s.getRange(2,1,last-1,t.ncol).getValues().forEach(function(r){ var o = _rowObj(t, r), st = S(o[_hkey('STATUS')]).toUpperCase();
    if (!S(o[_hkey('CHAVE')])) return; cont[st] = (cont[st] || 0) + 1;
    if (st === 'EM TRÂNSITO' && S(o[_hkey('OBS')]).indexOf('🤖 aprovada automaticamente') === 0){ var cl = o[_hkey('CLASSIFICADA EM')]; if (cl instanceof Date && cl.getTime() >= lim7 && auto.length < 40)   // v348: aprovadas sozinhas nos últimos 7 dias (o app mostra com "desfazer")
      auto.push({ chave:S(o[_hkey('CHAVE')]), nNF:S(o[_hkey('Nº')]), fornecedor:S(o[_hkey('FORNECEDOR')]), valor:N(o[_hkey('VALOR')]), produtor:_doc_(o[_hkey('PRODUTOR')]), em:_fmtDT(cl), obs:S(o[_hkey('OBS')]).replace(/^🤖 aprovada automaticamente:\s*/, '').slice(0, 160), xprods:S(o[_hkey('ITENS')]).split(' | ').filter(Boolean) }); }
    var nota = { chave:S(o[_hkey('CHAVE')]), fornecedor:S(o[_hkey('FORNECEDOR')]), cnpj:S(o[_hkey('CNPJ EMITENTE')]), produtor:_doc_(o[_hkey('PRODUTOR')]), nNF:S(o[_hkey('Nº')]), serie:S(o[_hkey('SÉRIE')]),   // v286: produtor (destinatário) na lista
      emissao:_fmtD(o[_hkey('EMISSÃO')]), valor:N(o[_hkey('VALOR')]), tipo:S(o[_hkey('TIPO')]), status:st, origem:S(o[_hkey('ORIGEM')]), obs:S(o[_hkey('OBS')]),
      capturada:_fmtDT(o[_hkey('CAPTURADA EM')]), recebida:_fmtD(o[_hkey('RECEBIDA EM')]), ia:iaParse_(o[_hkey('IA')]), xprods:S(o[_hkey('ITENS')]).split(' | ').filter(Boolean) };   // v290 · v313: itens
    if (quer.indexOf(st) >= 0 || quer.indexOf('TODAS') >= 0) out.push(nota);
    if (st === 'IGNORADA'){ ign.push(nota.chave);
      if (/fora da lista/.test(nota.obs) && nota.produtor && cfgA.produtores.indexOf(nota.cnpj) < 0){ var fo = fora[nota.produtor] = fora[nota.produtor] || { dest:nota.produtor, n:0, valor:0, notas:[] }; fo.n++; fo.valor += nota.valor; if (fo.notas.length < 4) fo.notas.push((nota.fornecedor || '?') + ' nº ' + nota.nNF); } }   // v444
    if (S(nota.obs).indexOf('⚠') === 0) alertas.push(nota); });
  var pasta = null; try { var cfgL = nfeConfig_(); if (cfgL.pasta){ var pp = nfePastas_(cfgL); pasta = { raiz:cfgL.pasta, entrada:pp.entrada.getId(), nome:S(pp.raiz.getName()), extra:cfgL.extra.length, dias:cfgL.extraDias }; } } catch (e) { pasta = null; }   // v343: o app mostra o link da NFe/Entrada · v344: nº de pastas extras
  return { ok:true, notas:out, alertas:alertas, contagem:cont, captura:nfeCapturaInfo_(), historico:nfeCapturaHist_(), ignoradas:ign, pasta:pasta, auto:auto, autoOn:!!cfgA.auto, gatilho:nfeGatilhoOk_(), varre:nfeVarreInfo_(), produtores:cfgA.produtores, fora:Object.keys(fora).map(function(k){ return fora[k]; }), entrada:nfeEntradaSaude_() };   // v348 · v442: gatilho, varredura, produtores · v444: ignoradas por destinatário fora da lista · v445: fila/presos da Entrada
}
// v309: entradas no tanque feitas por uma NF-e (id abnf:<chave>:<item>) marcadas como apagadas
function abastDaNotaApaga_(chave){ if (!sh(ABAST_SHEET)) return 0; var m = readMapApp(ABAST_SHEET), out = {}, n = 0, u = Date.now();
  Object.keys(m).forEach(function(k){ var a = m[k]; if (a && !a.del && String(a.id || k).indexOf('abnf:' + chave + ':') === 0){ var c = {}; for (var x in a) c[x] = a[x]; c.del = true; c._u = u; out[k] = c; n++; } });
  if (n) writeMapApp(ABAST_SHEET, out); return n; }
function nfeUma_(chave){
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, S(chave)); if (!row) return { ok:false, erro:'nota não encontrada' };
  var o = _rowObj(t, t.s.getRange(row,1,1,t.ncol).getValues()[0]), id = S(o[_hkey('FILE ID')]);
  if (!id) return { ok:false, erro:'XML da nota ainda não chegou' };
  return { ok:true, status:S(o[_hkey('STATUS')]), xml:_blobTxt(DriveApp.getFileById(id).getBlob()), ia:iaParse_(o[_hkey('IA')]) };   // v290: sugestão da IA junto
}
// classifica/recebe (RECEBIDA) ou ignora (IGNORADA) uma nota: status + NFE ITENS + de-para
function nfeClassifica_(c){
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, S(c.chave)); if (!row) return { rows:0, erro:'nota não encontrada' };
  var atual = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase();
  if (atual === 'CANCELADA') return { rows:0, erro:'nota cancelada' };
  // fase 3: EM TRÂNSITO (venda/remessa) · A ENTREGAR (faturamento = contrato) · RECEBIDA (entrada direta) · IGNORADA
  var st = S(c.status || 'RECEBIDA').toUpperCase(), agora = new Date(), vals = { 'STATUS':st, 'CLASSIFICADA EM':agora };
  // v347: depósito / retorno de armazém / estorno nunca vira compra (nem por app antigo): a compra é a NF de venda do fornecedor
  var tipoRow = S(t.s.getRange(row, t.col('TIPO') + 1).getValue()).toUpperCase();
  if (NFE_TIPO_NOTA_IGN_[tipoRow] && !c.forcar && ['RECEBIDA','EM TRÂNSITO','A ENTREGAR'].indexOf(st) >= 0 && (c.itens || []).some(function(it){ return !it.ignorar && S(it.produto); })){
    var obsRow = S(t.s.getRange(row, t.col('OBS') + 1).getValue()), mvv = obsRow.match(/NF n[º°o]\s*(\d{3,9})/i);
    return { rows:0, erro:'nota de ' + ({ DEPOSITO:'depósito em armazém geral', RETORNO_DEP:'retorno de depósito (entrega pelo armazém)', ESTORNO:'estorno' })[tipoRow] + ' não entra no estoque — a compra é a NF de venda do fornecedor' + (mvv ? ' (nº ' + mvv[1] + ')' : '') + '; receba essa e ignore esta' }; }
  // v309: nota já recebida na fazenda não volta para "em trânsito"/"a entregar" por um envio atrasado de outro aparelho
  if ((atual === 'RECEBIDA' || atual === 'RECEBIDA SEM XML') && (st === 'EM TRÂNSITO' || st === 'A ENTREGAR') && !c.forcar) return { rows:0, erro:'nota já recebida na fazenda — não volta para ' + st.toLowerCase() };
  var jaRecebida = atual === 'RECEBIDA' && !!c.reclass;   // v309: reclassificar mantém quem/quando recebeu
  if (st === 'RECEBIDA' && !jaRecebida){ vals['RECEBIDA EM'] = c.data ? new Date(S(c.data).slice(0,10) + 'T12:00:00') : agora; vals['RECEBIDA POR'] = S(c.por) || 'app'; }
  if (S(c.ref)) vals['CHAVE REFERENCIADA'] = S(c.ref);            // remessa → contrato (faturamento) · v309: vazio nunca apaga a referência que veio do XML
  if (c.obs) vals['OBS'] = S(c.obs);
  _setCells_(t, row, vals);
  var n = 0;
  if (c.itens && c.itens.length){
    var ti = sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS), s = ti.s, last = s.getLastRow();
    if (last >= 2){ var v = s.getRange(2, ti.col('CHAVE') + 1, last - 1, 1).getValues(), apagar = [];
      for (var i = 0; i < v.length; i++) if (S(v[i][0]) === S(c.chave)) apagar.push(i + 2);
      _delLinhas_(s, apagar); }
    n = _appendRowsByHeader_(ti, c.itens.map(function(it){ return { 'CHAVE':S(c.chave), 'Nº ITEM':S(it.n), 'CPROD':S(it.cprod), 'XPROD':S(it.xprod), 'CFOP':S(it.cfop), 'UCOM':S(it.ucom), 'QCOM':N(it.qcom),
        'PRODUTO APP':it.ignorar ? '' : S(it.produto), 'FATOR':N(it.fator) || 1, 'QTD APP':it.ignorar ? '' : N(it.qtd), 'UN APP':S(it.un), 'CUSTO UNIT. REAL':it.ignorar ? '' : N(it.custo),
        'QTD RECEBIDA':(it.ignorar || st !== 'RECEBIDA') ? '' : N(it.qtd), 'IGNORAR':it.ignorar ? 'SIM' : '', 'MÁQUINA':_manutDest_(it.dest) ? _manutMaqTxt_(it) : '' }; }));   // v443: rateio aparece como "A 60% + B 40%"
  }
  // v276: peças/serviços → aba MANUTENÇÃO MÁQUINAS (regrava a nota; ignorar/cancelar apaga)
  try { var cabM = {}; ['Nº','FORNECEDOR','CNPJ EMITENTE','PRODUTOR','EMISSÃO'].forEach(function(h){ cabM[h] = t.s.getRange(row, t.col(h) + 1).getValue(); });
    var manut = (c.itens || []).filter(function(it){ return _manutDest_(it.dest) && (S(it.maq) || it.dest === 'maquina' || _manutRateio_(it.rateio).length); });   // v285: máquina, oficina ou benfeitoria · v443: peça sem máquina entra como "a definir"; rateio
    if (manut.length || sh(MANUT_SHEET)) manutGrava_(S(c.chave), st === 'IGNORADA' ? [] : manut, { nNF:cabM['Nº'], fornecedor:cabM['FORNECEDOR'], cnpj:cabM['CNPJ EMITENTE'], produtor:_doc_(cabM['PRODUTOR']), data:_fmtD(cabM['EMISSÃO']) }); } catch (e) { Logger.log('manutenção ' + c.chave + ': ' + e); }
  if (c.depara && c.depara.length) writeDeParaNfe(c.depara);
  // contrato afetado: o próprio (faturamento) ou o da remessa
  var ref = S(t.s.getRange(row, t.col('CHAVE REFERENCIADA') + 1).getValue());
  if (st === 'A ENTREGAR') _atualizaContrato_(S(c.chave)); else if (ref) _atualizaContrato_(ref);
  try { if (['RECEBIDA','EM TRÂNSITO','A ENTREGAR'].indexOf(st) >= 0) finTitulosDaNota_(S(c.chave), c.dups, c.pag, S(c.categoria)); else if (st === 'IGNORADA'){ finCancelaTitulos_(S(c.chave), 'nota ignorada'); try { movDeleteBySources_([S(c.chave)]); } catch (e2) {} } }   // v273 (v276: categoria Manutenção) · v309: ignorar tira a entrada do razão
  catch (e) { Logger.log('títulos da nota ' + c.chave + ': ' + e); }
  var ne = 0; if (c.entrada && S(c.entrada.id)) try { ne = (writeCompraApp(c.entrada) || {}).rows || 0; } catch (e) { Logger.log('entrada da nota ' + c.chave + ': ' + e); }   // v309: entrada no razão no mesmo pedido
  if (st === 'DEVOLVIDA'){   // v316: mercadoria voltando ao fornecedor — SAÍDA no razão com a etiqueta da nota; entrada errada (mesma etiqueta) e compra do COMPRAS APP somem
    try { finCancelaTitulos_(S(c.chave), 'devolução ao fornecedor'); } catch (e) {}
    try { var cm = readMapApp('COMPRAS APP'); if (cm && cm[S(c.chave)] && !cm[S(c.chave)].del) writeCompraApp({ id:S(c.chave), del:true, itens:[], _u:Date.now() }); } catch (e) { Logger.log('compra da devolução ' + c.chave + ': ' + e); }
    try { var sd = c.saida || { itens:[] }; sd.id = S(c.chave); if (!S(sd.origem)) sd.origem = 'Devolução ao fornecedor · NF-e ' + S(t.s.getRange(row, t.col('Nº') + 1).getValue()); ne += (writeSaida(sd) || {}).rows || 0; } catch (e) { Logger.log('saída da devolução ' + c.chave + ': ' + e); }
  }
  return { rows:n + 1 + ne };
}
// ---- FASE 3: entrega futura (contratos = notas de FATURAMENTO) ----
var _LER_MEMO_ = null;   // memória de leituras durante UMA montagem da parte APP (só leitura, nada grava no meio)
function _ler_(name, cols){
  var mk = name + '|' + cols.join(','); if (_LER_MEMO_ && _LER_MEMO_[mk]) return _LER_MEMO_[mk];
  var t = sheetCols_(name, cols), s = t.s, last = s.getLastRow(), out = [];
  if (last >= 2) s.getRange(2,1,last-1,t.ncol).getValues().forEach(function(r, i){ var o = { __r:i + 2 }; cols.forEach(function(h){ o[h] = r[t.col(h)]; }); if (S(o[cols[0]])) out.push(o); });
  if (_LER_MEMO_) _LER_MEMO_[mk] = out;
  return out; }
var NFE_ATIVAS = ['EM TRÂNSITO','RECEBIDA','RECEBIDA SEM XML'];   // remessas que já abatem o contrato
// contratos de entrega futura: faturado × entregue (remessas vinculadas) × saldo por produto
var _CTR_MEMO_ = null;
function nfeContratos_(){
  if (_CTR_MEMO_) return _CTR_MEMO_;
  var idx = _ler_(NFE_IDX_SHEET, NFE_IDX_COLS), itens = _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS), porChave = {}, cfg = nfeConfig_(), hoje = new Date();
  itens.forEach(function(i){ (porChave[S(i['CHAVE'])] = porChave[S(i['CHAVE'])] || []).push(i); });
  var out = [];
  idx.forEach(function(n){
    var st = S(n['STATUS']).toUpperCase(); if (S(n['TIPO']) !== 'FATURAMENTO' || ['A ENTREGAR','ENTREGUE'].indexOf(st) < 0) return;
    var ch = S(n['CHAVE']), its = {}, ult = n['CLASSIFICADA EM'] instanceof Date ? n['CLASSIFICADA EM'] : null;
    (porChave[ch] || []).forEach(function(i){ var p = S(i['PRODUTO APP']); if (S(i['IGNORAR']) || !p) return;
      var x = its[p] || (its[p] = { produto:p, un:S(i['UN APP']), faturado:0, entregue:0, custo:N(i['CUSTO UNIT. REAL']) }); x.faturado += N(i['QTD APP']); });
    var rem = idx.filter(function(r){ return S(r['CHAVE REFERENCIADA']) === ch && NFE_ATIVAS.indexOf(S(r['STATUS']).toUpperCase()) >= 0; });
    rem.forEach(function(r){ (porChave[S(r['CHAVE'])] || []).forEach(function(i){ var p = S(i['PRODUTO APP']); if (S(i['IGNORAR']) || !its[p]) return; its[p].entregue += N(i['QTD APP']); });
      var d = r['CLASSIFICADA EM']; if (d instanceof Date && (!ult || d > ult)) ult = d; });
    var lista = Object.keys(its).map(function(p){ var x = its[p]; x.saldo = Math.max(0, Math.round((x.faturado - x.entregue) * 1e4) / 1e4); x.valorSaldo = x.saldo * x.custo; x.excesso = Math.max(0, x.entregue - x.faturado); return x; });
    var saldo = lista.reduce(function(a, x){ return a + x.saldo; }, 0), dias = ult ? Math.floor((hoje - ult) / 86400000) : null;
    out.push({ chave:ch, fornecedor:S(n['FORNECEDOR']), cnpj:S(n['CNPJ EMITENTE']), nNF:S(n['Nº']), serie:S(n['SÉRIE']), emissao:_fmtD(n['EMISSÃO']), valor:N(n['VALOR']),
      status:st, itens:lista, remessas:rem.map(function(r){ return { chave:S(r['CHAVE']), nNF:S(r['Nº']), status:S(r['STATUS']) }; }),
      saldoTotal:saldo, valorSaldo:lista.reduce(function(a, x){ return a + x.valorSaldo; }, 0), diasParado:dias, parado:saldo > 0 && dias != null && dias >= cfg.diasParado });
  });
  return out;
}
// contrato totalmente entregue vira ENTREGUE (e volta para A ENTREGAR se uma remessa for cancelada)
function _atualizaContrato_(chave){
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave); if (!row) return;
  var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase(); if (['A ENTREGAR','ENTREGUE'].indexOf(st) < 0) return;
  var c = nfeContratos_().filter(function(x){ return x.chave === chave; })[0]; if (!c) return;
  var novo = (c.itens.length && c.saldoTotal <= 0.0001) ? 'ENTREGUE' : 'A ENTREGAR';
  if (novo !== st) t.s.getRange(row, t.col('STATUS') + 1).setValue(novo);
}
// estados por PRODUTO (sem dados da nota) para a conta do "a comprar": a entregar · em trânsito · pendências · avariado
function nfeEstados_(){
  var out = { aEntregar:{}, emTransito:{}, pendencias:{}, avariado:{} };
  if (!sh(NFE_IDX_SHEET)) return out;
  var add = function(m, p, q){ if (p && q) m[p] = Math.round(((m[p] || 0) + q) * 1e4) / 1e4; };
  nfeContratos_().forEach(function(c){ if (c.status === 'A ENTREGAR') c.itens.forEach(function(x){ add(out.aEntregar, x.produto, x.saldo); }); });
  var idx = _ler_(NFE_IDX_SHEET, NFE_IDX_COLS), trans = {};
  idx.forEach(function(n){ if (S(n['STATUS']).toUpperCase() === 'EM TRÂNSITO') trans[S(n['CHAVE'])] = 1; });
  _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS).forEach(function(i){ if (trans[S(i['CHAVE'])] && !S(i['IGNORAR'])) add(out.emTransito, S(i['PRODUTO APP']), N(i['QTD APP'])); });
  if (typeof nfePendEstados_ === 'function') nfePendEstados_(out, add);   // fase 5
  return out;
}
// ---- FASE 4: recebimento na fazenda (tela Receber nota) ----
// consulta pela chave lida na câmera: status + itens já classificados (NFE ITENS)
function nfeChave_(chave, semVia){
  _nfeConsertoLeve_();
  chave = S(chave); var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave);
  if (!row) return { ok:true, encontrada:false };
  var o = {}; var r = t.s.getRange(row,1,1,t.ncol).getValues()[0]; NFE_IDX_COLS.forEach(function(h){ o[h] = r[t.col(h)]; });
  // v318: DANFE do armazém (depósito / retorno de depósito) ligado a uma NF de venda → o recebimento é da NF de venda
  var tpo = S(o['TIPO']), refo = S(o['CHAVE REFERENCIADA']);
  if (!semVia && (tpo === 'RETORNO_DEP' || tpo === 'DEPOSITO') && /^\d{44}$/.test(refo) && refo !== chave){
    var alvo = nfeChave_(refo, true);
    if (alvo && alvo.encontrada){ alvo.viaArmazem = { chave:chave, nNF:S(o['Nº']), fornecedor:S(o['FORNECEDOR']), tipo:tpo }; return alvo; } }
  var itens = _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS).filter(function(i){ return S(i['CHAVE']) === chave; }).map(function(i){
    return { n:S(i['Nº ITEM']), cprod:S(i['CPROD']), xprod:S(i['XPROD']), ucom:S(i['UCOM']), qcom:N(i['QCOM']), produto:S(i['PRODUTO APP']), fator:N(i['FATOR']) || 1,
      qtd:N(i['QTD APP']), un:S(i['UN APP']), custo:N(i['CUSTO UNIT. REAL']), ignorar:!!S(i['IGNORAR']), recebida:S(i['QTD RECEBIDA']) === '' ? null : N(i['QTD RECEBIDA']), maquina:S(i['MÁQUINA']) }; });   // v309: maquina (tanque) p/ o recebimento
  return { ok:true, encontrada:true, nota:{ chave:chave, status:S(o['STATUS']).toUpperCase(), tipo:S(o['TIPO']), fornecedor:S(o['FORNECEDOR']), cnpj:S(o['CNPJ EMITENTE']),
    nNF:S(o['Nº']), serie:S(o['SÉRIE']), emissao:_fmtD(o['EMISSÃO']), valor:N(o['VALOR']), ref:S(o['CHAVE REFERENCIADA']), obs:S(o['OBS']),
    recebida:_fmtD(o['RECEBIDA EM']), recebidaPor:S(o['RECEBIDA POR']), temXml:!!S(o['FILE ID']) }, itens:itens };
}
// recebimento conferido: status RECEBIDA, QTD RECEBIDA por item e (fase 5) pendências. Sem XML: cria a nota
// "RECEBIDA SEM XML" com os dados da própria chave e os itens informados; quando o XML chegar, casa sozinho.
// A ENTRADA no estoque vai pelo __entrada normal do app (id = chave) — reenviar não duplica.
function nfeRecebimento_(r){ var out = nfeRecebimentoGrava_(r);
  if (!out.erro && r && r.entrada && S(r.entrada.id)) try { out.rows += (writeCompraApp(r.entrada) || {}).rows || 0; } catch (e) { Logger.log('entrada do recebimento ' + r.chave + ': ' + e); }   // v309: entrada no razão no mesmo pedido
  if (!out.erro && r && /^\d{44}$/.test(S(r.viaArmazem))) try { var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), rw = _nfeLinha_(t, S(r.viaArmazem));   // v318: DANFE do armazém usado no recebimento
    if (rw) _setCells_(t, rw, { 'OBS':'entregue na fazenda em ' + (r.data ? S(r.data).slice(0,10) : _fmtD(new Date())) + ' — recebida pela NF de venda nº ' + String(+S(r.chave).slice(25,34)) }); } catch (e) { Logger.log('via armazém ' + r.chave + ': ' + e); }
  return out; }
function nfeRecebimentoGrava_(r){
  var chave = S(r.chave); if (!/^\d{44}$/.test(chave)) return { rows:0, erro:'chave inválida' };
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave), agora = new Date();
  var quando = r.data ? new Date(S(r.data).slice(0,10) + 'T12:00:00') : agora;
  if (!row){
    if (!r.semXml) return { rows:0, erro:'nota não encontrada' };
    row = _novaLinha_(t.s);
    _setCells_(t, row, { 'CHAVE':chave, 'CNPJ EMITENTE':chave.slice(6,20), 'Nº':String(+chave.slice(25,34)), 'SÉRIE':String(+chave.slice(22,25)),
      'FORNECEDOR':S(r.semXml.fornecedor), 'STATUS':'RECEBIDA SEM XML', 'ORIGEM':'recebimento', 'CAPTURADA EM':agora,
      'OBS':'recebida antes do XML — o XML casa sozinho quando chegar' });
  } else {
    var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase();
    if (st === 'CANCELADA') return { rows:0, erro:'nota cancelada' };
    if (['EM TRÂNSITO','RECEBIDA','RECEBIDA SEM XML'].indexOf(st) < 0){ var obsR = S(t.s.getRange(row, t.col('OBS') + 1).getValue()); return { rows:0, erro:'nota ' + st.toLowerCase() + ' — não pode ser recebida' + (st === 'IGNORADA' && obsR ? ' (' + obsR + ')' : '') }; }   // v317: diz qual nota receber
    if (st === 'RECEBIDA' && !r.refazer && !r.semXml) return { rows:0, erro:'nota já recebida na fazenda (' + _fmtD(t.s.getRange(row, t.col('RECEBIDA EM') + 1).getValue()) + ')' };   // v309: reenvio atrasado não sobrescreve quem recebeu
    if (st === 'EM TRÂNSITO') t.s.getRange(row, t.col('STATUS') + 1).setValue('RECEBIDA');
  }
  _setCells_(t, row, { 'RECEBIDA EM':quando, 'RECEBIDA POR':S(r.por) || 'app' });
  if (r.canhoto) _setCells_(t, row, { 'FOTO CANHOTO':S(r.canhoto) });
  var ti = sheetCols_(NFE_ITENS_SHEET, NFE_ITENS_COLS), s = ti.s, n = 0, itens = r.itens || [];
  if (r.semXml){   // itens informados na fazenda
    var last = s.getLastRow(); if (last >= 2){ var v = s.getRange(2, ti.col('CHAVE') + 1, last - 1, 1).getValues(), apagar = [];
      for (var i = 0; i < v.length; i++) if (S(v[i][0]) === chave) apagar.push(i + 2);
      _delLinhas_(s, apagar); }
    n = _appendRowsByHeader_(ti, itens.map(function(it, k){ return { 'CHAVE':chave, 'Nº ITEM':S(it.n || k + 1), 'PRODUTO APP':S(it.produto), 'QTD APP':N(it.qtdRecebida), 'UN APP':S(it.un), 'QTD RECEBIDA':N(it.qtdRecebida), 'FATOR':1 }; }));
  } else {
    var lin = _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS).filter(function(i){ return S(i['CHAVE']) === chave; });
    var lastI = s.getLastRow(), cq = ti.col('QTD RECEBIDA') + 1, colQ = lastI >= 2 ? s.getRange(2, cq, lastI - 1, 1).getValues() : [], mudou = false;
    itens.forEach(function(it){ var m = lin.filter(function(i){ return S(i['Nº ITEM']) === S(it.n); })[0];
      if (m && colQ[m.__r - 2]){ colQ[m.__r - 2][0] = N(it.qtdRecebida); mudou = true; n++; } });
    if (mudou) s.getRange(2, cq, colQ.length, 1).setValues(colQ);   // 1 escrita (antes: 1 por item)
  }
  if (typeof nfeGravaPendencias_ === 'function') nfeGravaPendencias_(chave, r, t, row);   // fase 5
  var ref = S(t.s.getRange(row, t.col('CHAVE REFERENCIADA') + 1).getValue()); if (ref) _atualizaContrato_(ref);
  return { rows:n + 1 };
}

// ===== FINANCEIRO — fase 2 (v273): cadastros (produtores, imóveis rurais, contas bancárias) e TÍTULOS a pagar/receber =====
// Abas por cabeçalho (como as de NF-e). O app lê tudo pela chave "financeiro" do pacote (só módulo Administrativo) e
// grava com __titulo (títulos) e __cadFin (cadastros, só ADMIN). Títulos de NF-e nascem na classificação da nota
// (parcelas do bloco de cobrança do XML); nota sem parcelas vira 1 título com vencimento = emissão e aviso.
var FIN_PROD_SHEET = 'PRODUTORES', FIN_IMOV_SHEET = 'IMÓVEIS RURAIS', FIN_CONTA_SHEET = 'CONTAS BANCÁRIAS', FIN_TIT_SHEET = 'TÍTULOS';
var FIN_PROD_COLS = ['CPF','NOME','E-MAIL CONTADOR','IMÓVEL PADRÃO','ATIVO','ATUALIZADO','ENDEREÇO','NÚMERO','COMPLEMENTO','BAIRRO','UF','COD MUNICÍPIO','CEP','TELEFONE','E-MAIL','FORMA APURAÇÃO'];   // v275: dados do 0030/0010 do LCDPR
var FIN_PROD_KEYS = ['cpf','nome','emailContador','imovelPadrao','ativo','atualizado','endereco','numero','complemento','bairro','uf','codMunicipio','cep','telefone','email','formaApur'];
var FIN_IMOV_COLS = ['CÓDIGO','NOME','CAD ITR','MUNICÍPIO','UF','EXPLORAÇÃO','PRODUTOR','PARTICIPAÇÃO %','FAZENDA APP','ATIVO','ATUALIZADO','CAEPF','INSCRIÇÃO ESTADUAL','ENDEREÇO','NÚMERO','COMPLEMENTO','BAIRRO','COD MUNICÍPIO','CEP'];   // v275: 0040
var FIN_IMOV_KEYS = ['codigo','nome','cadItr','municipio','uf','exploracao','produtor','participacao','fazendaApp','ativo','atualizado','caepf','ie','endereco','numero','complemento','bairro','codMunicipio','cep'];
var FIN_CP_SHEET = 'CONTRAPARTES';   // v275: condôminos/parceiros/arrendantes de cada imóvel (registro 0045)
var FIN_CP_COLS = ['ID','IMÓVEL','TIPO','CPF/CNPJ','NOME','PARTICIPAÇÃO %','ATUALIZADO'];
var FIN_CP_KEYS = ['id','imovel','tipo','doc','nome','participacao','atualizado'];
var FIN_CONTA_COLS = ['CÓDIGO','PRODUTOR','BANCO','AGÊNCIA','CONTA','TIPO','ATIVA','ATUALIZADO','SALDO INICIAL','DATA SALDO','PAÍS','NÚMERO BANCO'];   // v274: saldo inicial p/ o extrato · v275: 0050
var FIN_CONTA_KEYS = ['codigo','produtor','banco','agencia','conta','tipo','ativa','atualizado','saldoInicial','dataSaldo','pais','numBanco'];
var FIN_BAIXA_SHEET = 'BAIXAS';   // v274: cada pagamento/recebimento (o fato do caixa)
var FIN_BAIXA_COLS = ['ID','TÍTULO','PRODUTOR','CONTA','DATA','VALOR PAGO','JUROS','DESCONTO','COMPROVANTE','OBS','QUEM','ATUALIZADO','COMPENSAÇÃO','REF','BANCO ID'];   // v277: compensação de adiantamento (não é dinheiro) · v291: id da linha do extrato (conciliação)
var FIN_BAIXA_KEYS = ['id','titulo','produtor','conta','data','valorPago','juros','desconto','comprovante','obs','quem','atualizado','compensacao','ref','bancoId'];
// v291 (Fase B): conciliação bancária — linhas do extrato importado (OFX/CSV do BB e Sicoob) e regras de categoria por histórico
var BANCO_SHEET = 'EXTRATO BANCO', BANCO_COLS = ['ID','CONTA','PRODUTOR','DATA','VALOR','HISTÓRICO','DOC','TÍTULO','STATUS','BAIXA','IMPORTADO EM','QUEM','ATUALIZADO'];
var BANCO_KEYS = ['id','conta','produtor','data','valor','historico','doc','titulo','status','baixa','importadoEm','quem','atualizado'];
// v292 (Fase C): fechamento mensal enviado ao contador
var FECH_SHEET = 'FECHAMENTOS', FECH_COLS = ['ID','MÊS','PRODUTOR','ENVIADO EM','PARA','CC','QUEM','ENTRADAS','SAÍDAS','SALDO','PENDÊNCIAS','PASTA','ATUALIZADO'], FECH_KEYS = ['id','mes','produtor','enviadoEm','para','cc','quem','entradas','saidas','saldo','pendencias','pasta','atualizado'];
var BANCO_REGRA_SHEET = 'DE-PARA BANCO', BANCO_REGRA_COLS = ['CONTÉM','TIPO','CATEGORIA','PARTICIPANTE','QUEM','ATUALIZADO','DOC'], BANCO_REGRA_KEYS = ['contem','tipo','categoria','participanteNome','quem','atualizado','doc'];   // v310: DOC (CPF/CNPJ) da regra
var FIN_TIT_COLS = ['ID','TIPO','PRODUTOR','PARTICIPANTE','PARTICIPANTE NOME','DOC TIPO','DOC Nº','CHAVE','PARCELA','EMISSÃO','VENCIMENTO','VALOR','FORMA PGTO','CATEGORIA','IMÓVEL','STATUS','DATA PGTO','ORIGEM','OBS','ATUALIZADO','QUEM'];
var FIN_TIT_KEYS = ['id','tipo','produtor','participante','participanteNome','docTipo','docNum','chave','parcela','emissao','vencimento','valor','formaPgto','categoria','imovel','status','dataPgto','origem','obs','atualizado','quem'];
var FIN_CAD_ = { produtor:[FIN_PROD_SHEET, FIN_PROD_COLS, FIN_PROD_KEYS], imovel:[FIN_IMOV_SHEET, FIN_IMOV_COLS, FIN_IMOV_KEYS], conta:[FIN_CONTA_SHEET, FIN_CONTA_COLS, FIN_CONTA_KEYS], contraparte:[FIN_CP_SHEET, FIN_CP_COLS, FIN_CP_KEYS] };
var FIN_CONTADOR_ = { nome:'CONTADOR NOME', doc:'CONTADOR CPF-CNPJ', crc:'CONTADOR CRC', email:'CONTADOR E-MAIL', fone:'CONTADOR TELEFONE' };   // CONFIG APP (um contador para todos os produtores)
var FIN_TPAG_ = { '01':'Dinheiro','02':'Cheque','03':'Cartão de crédito','04':'Cartão de débito','05':'Crédito loja','10':'Vale alimentação','11':'Vale refeição','12':'Vale presente','13':'Vale combustível',
  '14':'Duplicata mercantil','15':'Boleto','16':'Depósito bancário','17':'PIX','18':'Transferência','19':'Carteira digital','90':'Sem pagamento','99':'Outros' };
function _finVal_(v){ return (v instanceof Date) ? _fmtD(v) : (typeof v === 'number' ? v : S(v)); }
function _finLer_(name, cols, keys){ return _ler_(name, cols).map(function(o){ var x = {}; keys.forEach(function(k, i){ x[k] = _finVal_(o[cols[i]]); }); return x; }); }
function _extratoAte_(){ var out = {}; try { var m = configAppMapa_(); Object.keys(m).forEach(function(k){ if (k.indexOf('EXTRATO ATE ') === 0) out[k.slice(12)] = S(m[k]).slice(0, 10); }); } catch (e) {} return out; }   // v313
function readFinanceiro(){
  return { extratoAte:_extratoAte_(), produtores:_finLer_(FIN_PROD_SHEET, FIN_PROD_COLS, FIN_PROD_KEYS), imoveis:_finLer_(FIN_IMOV_SHEET, FIN_IMOV_COLS, FIN_IMOV_KEYS),
    contas:_finLer_(FIN_CONTA_SHEET, FIN_CONTA_COLS, FIN_CONTA_KEYS), titulos:_finLer_(FIN_TIT_SHEET, FIN_TIT_COLS, FIN_TIT_KEYS),
    baixas:_finLer_(FIN_BAIXA_SHEET, FIN_BAIXA_COLS, FIN_BAIXA_KEYS), contrapartes:_finLer_(FIN_CP_SHEET, FIN_CP_COLS, FIN_CP_KEYS),
    contador:finContador_(), lcdprGerado:finLcdprGerado_(), extratoBanco:bancoExtratoLer_(), regrasBanco:sh(BANCO_REGRA_SHEET) ? _finLer_(BANCO_REGRA_SHEET, BANCO_REGRA_COLS, BANCO_REGRA_KEYS) : [], fechamentos:sh(FECH_SHEET) ? _finLer_(FECH_SHEET, FECH_COLS, FECH_KEYS) : [] };   // v291 · v292
}
// v292: fechamento do mês — salva os documentos no Drive (Financeiro/Fechamentos/AAAA-MM), envia ao contador pelo Gmail e registra na aba FECHAMENTOS.
// p = { cpf, mes:'AAAA-MM', para, cc, assunto, corpo, anexos:[{nome,mime,b64}], resumo:{entradas,saidas,saldo,pendencias}, soSalvar }
function fechamentoEnviar_(p, acc){
  var cpf = _doc_(p && p.cpf), mes = S(p && p.mes), quem = (acc && acc.u && (acc.u.nome || acc.u.login)) || 'app';
  if (!cpf || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { rows:0, erro:'produtor ou mês inválido' };
  var para = S(p.para).split(/[;,\s]+/).filter(function(e){ return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); }), cc = S(p.cc).split(/[;,\s]+/).filter(function(e){ return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); });
  if (!p.soSalvar && !para.length) return { rows:0, erro:'informe o e-mail do contador' };
  var out = { rows:0, pasta:'', enviado:false, arquivos:[] };
  try { var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
    var pasta = _pasta(_pasta(_pasta(base, 'Financeiro'), 'Fechamentos'), mes); out.pasta = pasta.getUrl();
    var blobs = (p.anexos || []).filter(function(a){ return a && a.b64; }).map(function(a){ var nome = S(a.nome) || ('anexo-' + Date.now()); var ex = pasta.getFilesByName(nome); while (ex.hasNext()) ex.next().setTrashed(true);   // regrava a mesma versão do mês
      var blob = Utilities.newBlob(Utilities.base64Decode(S(a.b64)), S(a.mime) || 'application/octet-stream', nome); var f = pasta.createFile(blob); out.arquivos.push({ nome:nome, url:f.getUrl() }); return blob; });
  } catch (e) { return { rows:0, erro:'Drive: ' + e }; }
  if (!p.soSalvar){ var assunto = S(p.assunto) || ('Fechamento ' + mes), corpo = S(p.corpo) || assunto, opts = { attachments:blobs, name:'Planejamento da Fazenda' }; if (cc.length) opts.cc = cc.join(',');
    try { GmailApp.sendEmail(para.join(','), assunto, corpo, opts); out.enviado = true; }
    catch (e1) { try { MailApp.sendEmail(para.join(','), assunto, corpo, opts); out.enviado = true; } catch (e2) { out.erro = 'e-mail não enviado: ' + e2 + ' (rode autorizarPermissoes no Apps Script)'; out.enviado = false; } } }   // v310: segue e registra "só salvo" com a pasta
  var r = p.resumo || {}, agora = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'), ant = null;
  if (sh(FECH_SHEET)) ant = _finLer_(FECH_SHEET, FECH_COLS, FECH_KEYS).filter(function(x){ return x.id === cpf + '|' + mes; })[0] || null;
  var jaEnv = ant && S(ant.enviadoEm) && !/^só salvo/.test(S(ant.enviadoEm));   // só salvar de novo não apaga um envio feito antes
  out.rows = _finUpsert_(FECH_SHEET, FECH_COLS, FECH_KEYS, [{ id:cpf + '|' + mes, mes:mes, produtor:cpf, enviadoEm:out.enviado ? agora : (jaEnv ? ant.enviadoEm : ((p.soSalvar || out.erro) ? 'só salvo ' + agora : '')), para:out.enviado ? para.join(', ') : (jaEnv ? ant.para : para.join(', ')), cc:out.enviado ? cc.join(', ') : (jaEnv ? ant.cc : cc.join(', ')), quem:quem, entradas:N(r.entradas), saidas:N(r.saidas), saldo:N(r.saldo), pendencias:N(r.pendencias), pasta:out.pasta }]);
  out.enviadoEm = out.enviado ? agora : (jaEnv ? ant.enviadoEm : 'só salvo ' + agora); return out;
}
// v291: linhas do extrato já tratadas (últimos 180 dias) — para outros aparelhos não reimportarem e para o histórico
function bancoExtratoLer_(){ if (!sh(BANCO_SHEET)) return []; var lim = new Date(); lim.setDate(lim.getDate() - 180); var l = Utilities.formatDate(lim, tz_(), 'yyyy-MM-dd');
  return _finLer_(BANCO_SHEET, BANCO_COLS, BANCO_KEYS).filter(function(x){ return S(x.data) >= l; }); }
// v291: grava a conciliação de um extrato. Ids determinísticos (conta + id da linha no banco): reenviar o mesmo arquivo nunca duplica.
// p = { conta, produtor, itens:[{ fitid, data, valor, historico, doc, titulo?, novo?:{tipo,categoria,participanteNome,imovel}, ignorar? }], regras:[{contem,tipo,categoria,participanteNome}] }
function conciliaGrava_(p, acc){
  var conta = S(p && p.conta), prod = _doc_(p && p.produtor), quem = (acc && acc.u && (acc.u.nome || acc.u.login)) || 'app';
  if (!conta) return { rows:0, erro:'conta obrigatória' };
  var agora = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'), titulos = [], baixas = [], linhas = [], n = { baixas:0, novos:0, ignorados:0, pulados:0 };
  var antes = {}; if (sh(BANCO_SHEET)) _finLer_(BANCO_SHEET, BANCO_COLS, BANCO_KEYS).forEach(function(x){ antes[S(x.id)] = x; });
  (p.itens || []).forEach(function(it){ var fit = S(it.fitid); if (!fit) return; var id = conta + '|' + fit, key = id.replace(/[^A-Za-z0-9|_.-]/g, '_'), v = N(it.valor), data = S(it.data).slice(0, 10), hist = S(it.historico).slice(0, 200);
    var ja = antes[id]; if (ja && S(ja.status) === 'CONCILIADO' && !it.refazer){ n.pulados++; return; }   // já tinha baixa desta linha: não mexe
    var lin = { id:id, conta:conta, produtor:prod, data:data, valor:v, historico:hist, doc:S(it.doc).slice(0, 40), titulo:'', status:'PENDENTE', baixa:'', importadoEm:ja && ja.importadoEm ? ja.importadoEm : agora, quem:quem };
    if (it.ignorar){ lin.status = 'IGNORADO'; n.ignorados++; linhas.push(lin); return; }
    var tid = S(it.titulo);
    if (!tid && it.novo && typeof it.novo === 'object'){ var nv = it.novo; tid = 'bk:' + key;
      titulos.push({ id:tid, tipo:v < 0 ? 'PAGAR' : 'RECEBER', produtor:prod, participante:_doc_(nv.participante), participanteNome:S(nv.participanteNome || hist).slice(0, 80), docTipo:'Extrato bancário', docNum:S(it.doc).slice(0, 40), chave:'', parcela:'', emissao:data, vencimento:data, valor:Math.abs(v),   // v310: CPF/CNPJ p/ o Livro Caixa
        formaPgto:S(nv.formaPgto || 'Débito em conta'), categoria:S(nv.categoria || 'Outros'), imovel:S(nv.imovel), status:'ABERTO', origem:'banco', obs:hist }); n.novos++; }
    if (!tid){ linhas.push(lin); return; }   // sem título e sem lançamento novo: fica pendente
    var bid = 'bb:' + key; baixas.push({ id:bid, titulo:tid, produtor:prod, conta:conta, data:data, valorPago:Math.abs(v), juros:0, desconto:0, comprovante:'', obs:'conciliação bancária: ' + hist, compensacao:'', ref:'', bancoId:id });
    lin.titulo = tid; lin.baixa = bid; lin.status = 'CONCILIADO'; n.baixas++; linhas.push(lin); });
  if (titulos.length) tituloGrava_(titulos, acc);
  if (baixas.length) baixaGrava_(baixas, acc);   // grava e recalcula os títulos (ABERTO/PARCIAL/PAGO)
  if (linhas.length) _finUpsert_(BANCO_SHEET, BANCO_COLS, BANCO_KEYS, linhas);
  var regras = (p.regras || []).filter(function(r){ return S(r.contem).length >= 3; }).map(function(r){ return { contem:S(r.contem).toUpperCase().slice(0, 60), tipo:S(r.tipo), categoria:S(r.categoria), participanteNome:S(r.participanteNome).slice(0, 80), doc:_doc_(r.doc), quem:quem }; });   // v310: doc
  if (regras.length) _finUpsert_(BANCO_REGRA_SHEET, BANCO_REGRA_COLS, BANCO_REGRA_KEYS, regras);
  if (/^\d{4}-\d{2}-\d{2}$/.test(S(p.ate))){ try { var jaAte = S(configAppMapa_()['EXTRATO ATE ' + conta.toUpperCase()]); if (!jaAte || S(p.ate) > jaAte) configAppGravar_('EXTRATO ATE ' + conta.toUpperCase(), S(p.ate), 'até que data o extrato desta conta já foi importado (checklist do fechamento)'); } catch (e) {} }   // v313
  n.rows = linhas.length + regras.length; return n;
}
// v291: sugestão de categoria pela IA para históricos sem regra (uma chamada para o lote). Sem chave: devolve vazio.
function bancoIa_(p){ var key = iaChave_(); if (!key) return { ok:false, semChave:true, sug:[] }; var itens = (p && p.itens || []).slice(0, 60); if (!itens.length) return { ok:true, sug:[] };
  var cats = ['Insumos','Sementes','Fertilizantes','Defensivos','Combustível','Manutenção','Mão de obra','Arrendamento','Serviços','Impostos','Financiamento','Energia','Frete','Alimentação','Escritório / limpeza','Veículos','Venda de grãos','Adiantamento','Outros'];   // v345: despesas de consumo
  var system = 'Você classifica lançamentos de extrato bancário de uma fazenda de grãos no Brasil. Para cada item devolva a categoria (uma de: ' + cats.join(', ') + '), um nome curto da contraparte (empresa/pessoa/banco, sem números) e confianca 0-1. Valor negativo = saída (pagamento), positivo = entrada. Tarifas, pacotes de serviços e IOF → categoria Outros com nome "Tarifa bancária". Transferência entre contas do próprio produtor → categoria "Transferência". Responda SOMENTE JSON: {"itens":[{"i":0,"categoria":"","nome":"","confianca":0.0}]}';
  var payload = { model:IA_MODELO, max_tokens:1500, system:system, messages:[{ role:'user', content:JSON.stringify(itens.map(function(x, i){ return { i:i, historico:S(x.historico).slice(0, 120), valor:N(x.valor) }; })) }] };
  try { var resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true });
    if (resp.getResponseCode() !== 200) return { ok:false, erro:'IA recusou (HTTP ' + resp.getResponseCode() + ')', sug:[] };
    var j = JSON.parse(resp.getContentText()), texto = (j.content || []).map(function(c){ return c.text || ''; }).join(''); var o = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1));
    return { ok:true, sug:(o.itens || []).map(function(x){ var c = S(x.categoria); return { i:+x.i, categoria:cats.indexOf(c) >= 0 || c === 'Transferência' ? c : 'Outros', nome:S(x.nome).slice(0, 60), confianca:Math.max(0, Math.min(1, +x.confianca || 0)) }; }) };
  } catch (e) { return { ok:false, erro:'IA: ' + e, sug:[] }; }
}
// v275: contador (CONFIG APP) e carimbo "LCDPR gerado" por produtor/ano
function finContador_(){ var m = configAppMapa_(), o = {}; Object.keys(FIN_CONTADOR_).forEach(function(k){ o[k] = S(m[FIN_CONTADOR_[k]]); }); return o; }
function finLcdprGerado_(){ var m = configAppMapa_(), o = {}; Object.keys(m).forEach(function(k){ var mt = k.match(/^LCDPR GERADO (\d+) (\d{4})$/); if (mt) o[mt[1] + '|' + mt[2]] = m[k]; }); return o; }
// ---- v274: BAIXAS (pagamento/recebimento na conta do produtor) ----
// abatido do título = valor pago − juros + desconto; saldo = valor − Σ abatidos; status ABERTO / PARCIAL / PAGO
function baixaGrava_(p, acc){
  var itens = Array.isArray(p) ? p : (p && p.baixas) ? p.baixas : [p];
  var quem = (acc && acc.u && (acc.u.nome || acc.u.login)) || 'app', afetados = {};
  itens = itens.map(function(it){ var x = {}; for (var k in it) x[k] = it[k];
    if (!x.id) x.id = 'b:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (x.produtor !== undefined) x.produtor = _doc_(x.produtor);
    ['valorPago','juros','desconto'].forEach(function(k){ if (x[k] !== undefined) x[k] = N(x[k]); });
    if (!x.del) x.quem = quem;
    return x; });
  // título de cada baixa (p/ exclusão, busca na aba)
  var antes = _ler_(FIN_BAIXA_SHEET, FIN_BAIXA_COLS), tituloDe = {}; antes.forEach(function(b){ tituloDe[S(b['ID'])] = S(b['TÍTULO']); });
  itens.forEach(function(x){ var t = S(x.titulo) || tituloDe[S(x.id)]; if (t) afetados[t] = 1; });
  var n = _finUpsert_(FIN_BAIXA_SHEET, FIN_BAIXA_COLS, FIN_BAIXA_KEYS, itens);
  // v308: baixa apagada → a linha do EXTRATO BANCO que ela conciliou volta a PENDENTE (antes ficava CONCILIADO para sempre)
  var dels = itens.filter(function(x){ return x.del; }).map(function(x){ return S(x.id); });
  if (dels.length) try { var ext = _ler_(BANCO_SHEET, BANCO_COLS), solta = [];
    ext.forEach(function(l){ if (dels.indexOf(S(l['BAIXA'])) >= 0) solta.push({ id:S(l['ID']), status:'PENDENTE', baixa:'', titulo:'' }); });
    if (solta.length) _finUpsert_(BANCO_SHEET, BANCO_COLS, BANCO_KEYS, solta); } catch (e) {}
  finRecalcTitulos_(Object.keys(afetados));
  return { rows:n };
}
function finRecalcTitulos_(ids){
  if (!ids.length) return;
  var _m = _LER_MEMO_; _LER_MEMO_ = null;   // relê as abas (acabaram de mudar)
  var bx = _ler_(FIN_BAIXA_SHEET, FIN_BAIXA_COLS), t = sheetCols_(FIN_TIT_SHEET, FIN_TIT_COLS), tit = _ler_(FIN_TIT_SHEET, FIN_TIT_COLS), agora = new Date();
  ids.forEach(function(id){ var r = tit.filter(function(x){ return S(x['ID']) === id; })[0]; if (!r) return;
    var st = S(r['STATUS']).toUpperCase(); if (st === 'CANCELADO') return;
    var ab = 0, ult = ''; bx.forEach(function(b){ if (S(b['TÍTULO']) !== id) return; ab += N(b['VALOR PAGO']) - N(b['JUROS']) + N(b['DESCONTO']); var d = _fmtD(b['DATA']); if (d > ult) ult = d; });
    var saldo = N(r['VALOR']) - ab, novo = ab <= 0.004 ? 'ABERTO' : (saldo <= 0.004 ? 'PAGO' : 'PARCIAL');   // sem baixa nenhuma volta a ABERTO
    _setCells_(t, r.__r, { 'STATUS':novo, 'DATA PGTO':ult, 'ATUALIZADO':agora }); });
  _LER_MEMO_ = _m;
}
// comprovante da baixa (foto ou PDF) → pasta Financeiro/Comprovantes ao lado da planilha
function finArquivo_(f){
  if (!f || !f.b64) return { url:'' };
  var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
  var pasta = _pasta(_pasta(base, 'Financeiro'), 'Comprovantes');
  var blob = Utilities.newBlob(Utilities.base64Decode(S(f.b64)), S(f.mime) || 'image/jpeg', S(f.nome) || ('comprovante-' + Date.now() + '.jpg'));
  var file = pasta.createFile(blob); return { url:file.getUrl(), id:file.getId() };
}
// CPFs/CNPJs dos produtores ativos da aba PRODUTORES (entra na lista da captura de NF-e)
function finProdutoresAtivos_(){ if (!sh(FIN_PROD_SHEET)) return [];
  return _ler_(FIN_PROD_SHEET, FIN_PROD_COLS).filter(function(o){ return !/^(N|NÃO|NAO|0|FALSE)$/i.test(S(o['ATIVO'])); }).map(function(o){ return _doc_(o['CPF']); }).filter(Boolean); }
// grava/apaga linhas de uma aba por chave (1ª coluna): itens [{...keys, del}] — reenviar não duplica
function _finUpsert_(name, cols, keys, itens, extra){
  var t = sheetCols_(name, cols), lin = _ler_(name, cols), rowOf = {}, agora = new Date(), n = 0, apagar = [], novos = [];
  lin.forEach(function(o){ rowOf[S(o[cols[0]])] = o.__r; });
  (itens || []).forEach(function(it){ var id = S(it[keys[0]]); if (!id) return;
    var r = rowOf[id];
    if (it.del){ if (r) apagar.push(r); n++; return; }
    var vals = {}; keys.forEach(function(k, i){ if (it[k] !== undefined) vals[cols[i]] = (typeof it[k] === 'number') ? it[k] : S(it[k]); });
    if (extra) extra(vals, it); vals['ATUALIZADO'] = agora;
    if (r) _setCells_(t, r, vals); else novos.push(vals);
    n++; });
  if (apagar.length) _delLinhas_(t.s, apagar);
  if (novos.length) _appendRowsByHeader_(t, novos);
  return n;
}
function cadFinGrava_(p){
  var tipo = S(p && p.tipo);
  if (tipo === 'contador'){ var it0 = (p.itens || [])[0] || {}; Object.keys(FIN_CONTADOR_).forEach(function(k){ if (it0[k] !== undefined) configAppGravar_(FIN_CONTADOR_[k], S(it0[k]), 'contador do Livro Caixa (LCDPR, registro 9999)'); }); return { rows:1 }; }
  if (tipo === 'financeiro'){ var fb = (p.itens || [])[0] || {}; if (fb.bloqueado !== undefined) configAppGravar_('FINANCEIRO BLOQUEADO', fb.bloqueado ? 'SIM' : 'NÃO', 'SIM = o app não deixa criar, editar ou baixar títulos, conciliar o banco nem fechar o mês (v441). Liga/desliga em Escritório → Cadastros.'); return { rows:1 }; }   // v441
  if (tipo === 'maquinas'){ var mq = (p.itens || [])[0] || {}; if (mq.whats !== undefined) configAppGravar_('WHATSAPP MAQUINAS', S(mq.whats).replace(/\D/g, ''), 'número que recebe os abastecimentos por WhatsApp (QR das etiquetas)'); return { rows:1 }; }   // v299
  if (tipo === 'pesagem'){ var ps = (p.itens || [])[0] || {}; if (ps.link !== undefined) configAppGravar_('PLANILHA PESAGEM', S(ps.link), 'planilha do app Pesagem v2 (balança): contratos de venda, cargas e NFAs');
    if (ps.depara !== undefined) configAppGravar_('PESAGEM DEPARA', JSON.stringify(ps.depara || {}), 'de-para produto da balança → cultura do app');
    try { CacheService.getScriptCache().remove('pes_busca'); } catch (e) {} return { rows:1 }; }
  if (tipo === 'lcdpr'){ var g = (p.itens || [])[0] || {}; if (!_doc_(g.cpf) || !/^\d{4}$/.test(S(g.ano))) return { rows:0, erro:'cpf/ano' };
    configAppGravar_('LCDPR GERADO ' + _doc_(g.cpf) + ' ' + S(g.ano), Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm') + (g.quem ? ' por ' + S(g.quem) : ''), 'arquivo do Livro Caixa gerado pelo app'); return { rows:1 }; }
  var def = FIN_CAD_[tipo]; if (!def) return { rows:0, erro:'cadastro desconhecido: ' + tipo };
  var itens = (p.itens || []).map(function(it){ var x = {}; for (var k in it) x[k] = it[k];
    if (tipo === 'produtor') x.cpf = _doc_(it.cpf); if (tipo === 'imovel' || tipo === 'conta') x.produtor = _doc_(it.produtor); if (tipo === 'contraparte' && x.doc !== undefined) x.doc = _doc_(x.doc); return x; });
  return { rows:_finUpsert_(def[0], def[1], def[2], itens) };
}
function tituloGrava_(p, acc){
  var itens = Array.isArray(p) ? p : (p && p.titulos) ? p.titulos : [p];
  var quem = (acc && acc.u && (acc.u.nome || acc.u.login)) || 'app';
  itens = itens.map(function(it){ var x = {}; for (var k in it) x[k] = it[k];
    if (!x.id) x.id = 'm:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (x.produtor !== undefined) x.produtor = _doc_(x.produtor); if (x.participante !== undefined) x.participante = _doc_(x.participante);
    if (x.valor !== undefined) x.valor = N(x.valor); x.quem = quem; if (!x.del && !x.status) x.status = 'ABERTO'; if (!x.del && !x.tipo) x.tipo = 'PAGAR'; if (!x.del && !x.origem) x.origem = 'manual';
    return x; });
  var n = _finUpsert_(FIN_TIT_SHEET, FIN_TIT_COLS, FIN_TIT_KEYS, itens);
  try { var rec = itens.filter(function(x){ return !x.del && x.valor !== undefined && S(x.status).toUpperCase() !== 'CANCELADO'; }).map(function(x){ return S(x.id); }); if (rec.length) finRecalcTitulos_(rec); } catch (e) {}   // v310: valor editado → PARCIAL/PAGO conferem com as baixas
  return { rows:n };
}
// parcelas (cobr/dup) e forma de pagamento (pag/detPag) do XML da nota
function finDupsGs_(txt){
  var out = { dups:[], pag:[] }; if (!txt) return out;
  try { var root = XmlService.parse(txt).getRootElement(), inf = _xfirst(root, 'infNFe'); if (!inf) return out;
    _xall(inf, 'dup').forEach(function(d){ out.dups.push({ n:_xt(d,'nDup'), venc:_xt(d,'dVenc').slice(0,10), valor:parseFloat(_xt(d,'vDup')) || 0 }); });
    _xall(inf, 'detPag').forEach(function(d){ out.pag.push({ t:_xt(d,'tPag'), v:parseFloat(_xt(d,'vPag')) || 0 }); });
  } catch (e) {}
  return out;
}
function finFormaPgto_(pag){ var ts = []; (pag || []).forEach(function(x){ var l = FIN_TPAG_[S(x.t)] || (x.t ? 'Código ' + x.t : ''); if (l && l !== 'Sem pagamento' && ts.indexOf(l) < 0) ts.push(l); }); return ts.join(' + '); }
// títulos de UMA nota, a partir da linha da NFE RECEBIDAS + XML guardado no Drive (reserva: parcelas enviadas pelo app).
// Idempotente: regrava os títulos ABERTOS da nota; os PAGOS/CANCELADOS ficam como estão.
function finTitulosDaNota_(chave, dupsApp, pagApp, categoria, tipoTit){
  chave = S(chave); if (!/^\d{44}$/.test(chave)) return 0;
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave); if (!row) return 0;
  var o = _rowObj(t, t.s.getRange(row, 1, 1, t.ncol).getValues()[0]), g = function(h){ return o[_hkey(h)]; };
  var st = S(g('STATUS')).toUpperCase(), tipoNota = S(g('TIPO')).toUpperCase();
  if (tipoNota === 'REMESSA') return 0;   // remessa de entrega futura: o dinheiro é da nota de faturamento
  if (tipoNota === 'RETORNO' || tipoNota === 'TROCA' || NFE_TIPO_NOTA_IGN_[tipoNota]) return 0;   // v314: troca/devolução com o fornecedor: ninguém paga nada · v317: estorno/depósito
  var xmlId = S(g('FILE ID')), info = { dups:[], pag:[] };
  if (xmlId){ try { info = finDupsGs_(_blobTxt(DriveApp.getFileById(xmlId).getBlob())); } catch (e) {} }
  if (!info.dups.length && dupsApp && dupsApp.length) info.dups = dupsApp.map(function(d){ return { n:S(d.n), venc:S(d.venc).slice(0,10), valor:N(d.valor) }; });
  if (!info.pag.length && pagApp && pagApp.length) info.pag = pagApp;
  if (!info.dups.filter(function(d){ return d.valor > 0; }).length && info.pag.length && info.pag.every(function(p){ return S(p.t) === '90'; })) return 0;   // v314: XML diz "sem pagamento" (tPag 90) e não tem parcela: bonificação, troca… não vira título
  var emissao = _fmtD(g('EMISSÃO')), vNF = N(g('VALOR')), forma = finFormaPgto_(info.pag);
  var dups = info.dups.filter(function(d){ return d.valor > 0; });
  var semParc = !dups.length; if (semParc) dups = [{ n:'1', venc:emissao, valor:vNF }];
  var tit = _ler_(FIN_TIT_SHEET, FIN_TIT_COLS), fechados = {}, abertos = [], ajustes = {};
  tit.forEach(function(x){ if (S(x['CHAVE']) !== chave) return; var s = S(x['STATUS']).toUpperCase();
    if (s === 'ABERTO'){ abertos.push(x['__r']); if (S(x['QUEM']) && S(x['QUEM']) !== 'nota') ajustes[S(x['ID'])] = { vencimento:_fmtD(x['VENCIMENTO']), categoria:S(x['CATEGORIA']), imovel:S(x['IMÓVEL']), obs:S(x['OBS']), formaPgto:S(x['FORMA PGTO']) }; }   // v310: o que a pessoa ajustou no Financeiro não se perde ao reclassificar
    else fechados[S(x['ID'])] = 1; });
  if (abertos.length) _delLinhas_(sheetCols_(FIN_TIT_SHEET, FIN_TIT_COLS).s, abertos);
  var base = { tipo:S(tipoTit) === 'RECEBER' ? 'RECEBER' : 'PAGAR', produtor:_doc_(g('PRODUTOR')), participante:S(g('CNPJ EMITENTE')), participanteNome:S(g('FORNECEDOR')), docTipo:'1 - Nota fiscal', docNum:S(g('Nº')) + (S(g('SÉRIE')) ? '/' + S(g('SÉRIE')) : ''),
    chave:chave, emissao:emissao, formaPgto:forma, categoria:S(categoria) || 'Insumos', origem:(st === 'A ENTREGAR' || tipoNota === 'FATURAMENTO') ? 'contrato' : 'nfe', status:'ABERTO', quem:'nota' };
  var novos = [];
  dups.forEach(function(d, i){ var id = chave + '-' + (S(d.n) || String(i + 1)); if (fechados[id]) return;
    var x = {}; for (var k in base) x[k] = base[k];
    x.id = id; x.parcela = (i + 1) + '/' + dups.length; x.vencimento = d.venc || emissao; x.valor = d.valor;
    x.obs = semParc ? 'sem parcelas no XML: vencimento = emissão — confirmar' : '';
    var aj = ajustes[id]; if (aj){ if (aj.vencimento) x.vencimento = aj.vencimento; if (aj.categoria) x.categoria = aj.categoria; if (aj.imovel) x.imovel = aj.imovel; if (aj.obs) x.obs = aj.obs; if (aj.formaPgto) x.formaPgto = aj.formaPgto; x.quem = 'nota (ajustes mantidos)'; }
    novos.push(x); });
  return _finUpsert_(FIN_TIT_SHEET, FIN_TIT_COLS, FIN_TIT_KEYS, novos);
}
function finCancelaTitulos_(chave, motivo){
  var t = sheetCols_(FIN_TIT_SHEET, FIN_TIT_COLS), agora = new Date(), n = 0;
  _ler_(FIN_TIT_SHEET, FIN_TIT_COLS).forEach(function(x){ if (S(x['CHAVE']) !== S(chave) || S(x['STATUS']).toUpperCase() !== 'ABERTO') return;
    _setCells_(t, x['__r'], { 'STATUS':'CANCELADO', 'OBS':S(motivo), 'ATUALIZADO':agora }); n++; });
  return n;
}
// ===== v277: VENDAS DO PRODUTOR (nota de venda emitida pelo produtor ou contranota do comprador) =====
var VENDAS_SHEET = 'VENDAS';
var VENDAS_COLS = ['ID','CHAVE','Nº','DATA','COMPRADOR','CNPJ','PRODUTOR','PRODUTO','CULTURA APP','SAFRA','QTD KG','SACAS 60','PREÇO/SC','VALOR','OBS','ATUALIZADO','CONTRATO','TICKET'];   // v279: contrato e ticket da balança
var VENDAS_KEYS = ['id','chave','nNF','data','comprador','cnpj','produtor','produto','cultura','safra','kg','sacas','precoSc','valor','obs','atualizado','contrato','ticket'];
function readVendas(){ if (!sh(VENDAS_SHEET)) return []; return _ler_(VENDAS_SHEET, VENDAS_COLS).map(function(o){ var x = {}; VENDAS_KEYS.forEach(function(k, i){ var v = o[VENDAS_COLS[i]]; x[k] = (v instanceof Date) ? _fmtD(v) : (typeof v === 'number' ? v : S(v)); }); return x; }); }
function vendasGrava_(chave, lista, cab){
  chave = S(chave); var t = sheetCols_(VENDAS_SHEET, VENDAS_COLS), s = t.s, last = s.getLastRow();
  if (last >= 2){ var v = s.getRange(2, t.col('CHAVE') + 1, last - 1, 1).getValues(), apagar = []; for (var i = 0; i < v.length; i++) if (S(v[i][0]) === chave) apagar.push(i + 2); _delLinhas_(s, apagar); }
  if (!lista || !lista.length) return 0; var agora = new Date();
  return _appendRowsByHeader_(t, lista.map(function(m, k){ var sc = N(m.sacas) || (N(m.kg) / 60); return { 'ID':chave + '-' + S(m.n || k + 1), 'CHAVE':chave, 'Nº':S(cab.nNF), 'DATA':S(cab.data), 'COMPRADOR':S(cab.comprador), 'CNPJ':S(cab.cnpj), 'PRODUTOR':S(cab.produtor),
    'PRODUTO':S(m.xprod), 'CULTURA APP':S(cab.cultura), 'SAFRA':S(cab.safra), 'QTD KG':N(m.kg), 'SACAS 60':Math.round(sc * 100) / 100, 'PREÇO/SC':sc > 0 ? Math.round(N(m.valor) / sc * 100) / 100 : '', 'VALOR':N(m.valor), 'OBS':S(m.obs), 'ATUALIZADO':agora, 'CONTRATO':S(cab.contrato), 'TICKET':S(cab.ticket) }; }));
}
// confirma (ou desfaz) uma venda: status VENDA, aba VENDAS, títulos A RECEBER (parcelas) e compensações de adiantamento
function nfeVenda_(p, acc){
  var chave = S(p && p.chave); if (!/^\d{44}$/.test(chave)) return { rows:0, erro:'chave inválida' };
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave); if (!row) return { rows:0, erro:'nota não encontrada' };
  var st = S(t.s.getRange(row, t.col('STATUS') + 1).getValue()).toUpperCase(); if (st === 'CANCELADA') return { rows:0, erro:'nota cancelada' };
  var agora = new Date();
  if (p.desfazer){ var vd = { 'STATUS':'A CLASSIFICAR', 'TIPO':S(p.tipo) || 'OUTRA', 'OBS':'não é venda — voltou para compra' };
    try { var fid = S(t.s.getRange(row, t.col('FILE ID') + 1).getValue()); if (fid){ var nx = nfeLerGs_(_blobTxt(DriveApp.getFileById(fid).getBlob())); if (nx && !nx.erro){ vd['PRODUTOR'] = nx.dest; vd['CNPJ EMITENTE'] = nx.cnpj; vd['FORNECEDOR'] = nx.fornecedor; if (!S(p.tipo)) vd['TIPO'] = nx.tipo || 'OUTRA'; } } } catch (e) { Logger.log('desfazer venda ' + chave + ': ' + e); }   // v309: a linha volta a ser do fornecedor de verdade
    _setCells_(t, row, vd); vendasGrava_(chave, [], {}); finCancelaTitulos_(chave, 'venda desfeita'); return { rows:1 }; }
  var vals = { 'STATUS':'VENDA', 'TIPO':'VENDA PRODUTOR', 'CLASSIFICADA EM':agora };
  if (S(p.comprador)) vals['FORNECEDOR'] = S(p.comprador); if (_doc_(p.cnpj)) vals['CNPJ EMITENTE'] = _doc_(p.cnpj); if (_doc_(p.produtor)) vals['PRODUTOR'] = _doc_(p.produtor);
  _setCells_(t, row, vals);
  var g = function(h){ return t.s.getRange(row, t.col(h) + 1).getValue(); };
  var cab = { nNF:S(g('Nº')), data:_fmtD(g('EMISSÃO')), comprador:S(g('FORNECEDOR')), cnpj:S(g('CNPJ EMITENTE')), produtor:_doc_(g('PRODUTOR')), cultura:S(p.cultura), safra:S(p.safra), contrato:S(p.contrato), ticket:S(p.ticket) };
  var n = vendasGrava_(chave, p.itens || [], cab);
  try { finTitulosDaNota_(chave, p.dups, p.pag, 'Venda de grãos', 'RECEBER'); } catch (e) { Logger.log('títulos da venda ' + chave + ': ' + e); }
  // compensação de adiantamento: baixa marcada (conta 999) nos títulos da venda, em ordem de vencimento; não é dinheiro novo (fica fora do Livro Caixa e do extrato)
  var comp = (p.compensar || []).filter(function(c){ return N(c.valor) > 0 && S(c.ref); });
  if (comp.length){ var _m = _LER_MEMO_; _LER_MEMO_ = null;
    var abertos = _ler_(FIN_TIT_SHEET, FIN_TIT_COLS).filter(function(x){ return S(x['CHAVE']) === chave && S(x['STATUS']).toUpperCase() === 'ABERTO'; }).sort(function(a, b){ return S(_fmtD(a['VENCIMENTO'])).localeCompare(S(_fmtD(b['VENCIMENTO']))); });
    var bx = _ler_(FIN_BAIXA_SHEET, FIN_BAIXA_COLS), saldoT = {}; abertos.forEach(function(x){ saldoT[S(x['ID'])] = N(x['VALOR']); });
    bx.forEach(function(b){ var id = S(b['TÍTULO']); if (saldoT[id] != null) saldoT[id] -= N(b['VALOR PAGO']) - N(b['JUROS']) + N(b['DESCONTO']); });
    var baixas = [], hoje = Utilities.formatDate(agora, tz_(), 'yyyy-MM-dd');
    comp.forEach(function(c){ var resta = N(c.valor);
      abertos.forEach(function(x){ if (resta <= 0.004) return; var id = S(x['ID']), sd = saldoT[id] || 0; if (sd <= 0.004) return; var v = Math.min(sd, resta);
        baixas.push({ titulo:id, produtor:cab.produtor, conta:'999', data:hoje, valorPago:Math.round(v * 100) / 100, juros:0, desconto:0, compensacao:'S', ref:S(c.ref), obs:'compensação de adiantamento ' + S(c.ref) + (c.obs ? ' · ' + S(c.obs) : '') });
        saldoT[id] = sd - v; resta -= v; }); });
    _LER_MEMO_ = _m; if (baixas.length) baixaGrava_({ baixas:baixas }, acc); }
  return { rows:n + 1 };
}
// ===== v279: BALANÇA (app Pesagem v2) — contratos de venda, cargas expedidas e NFAs, SÓ LEITURA =====
// CONFIG APP → PLANILHA PESAGEM = link (ou id) da planilha do Pesagem v2 (abas Contratos, Pesagem, NFAs_Emitidas);
// PESAGEM DEPARA = JSON {produto da balança: cultura do app}. A balança continua dona dos contratos e das cargas;
// aqui nada é gravado lá. Sem link, procura sozinha (1× a cada 6 h) a planilha com as abas Pesagem + Contratos.
function pesagemCfg_(){ var m = configAppMapa_(), dp = {}; try { dp = JSON.parse(m['PESAGEM DEPARA'] || '{}') || {}; } catch (e) { dp = {}; } return { link:S(m['PLANILHA PESAGEM']), depara:dp }; }
function localizarPlanilhaPesagem_(){
  var c = CacheService.getScriptCache(); if (c.get('pes_busca')) return ''; c.put('pes_busca', '1', 21600);
  var desde = Utilities.formatDate(new Date(Date.now() - 60 * 86400000), 'UTC', 'yyyy-MM-dd'), meu = ss().getId(), n = 0;
  var it = DriveApp.searchFiles("mimeType = 'application/vnd.google-apps.spreadsheet' and modifiedDate > '" + desde + "' and trashed = false");
  while (it.hasNext() && n < 60){ var f = it.next(); n++; if (f.getId() === meu) continue;
    try { var b = SpreadsheetApp.openById(f.getId());
      if (b.getSheetByName('Pesagem') && b.getSheetByName('Contratos')){ configAppGravar_('PLANILHA PESAGEM', f.getUrl(), 'planilha do app Pesagem v2 (achada automaticamente). Troque o link se for outra.'); return f.getId(); } } catch (e) {} }
  return '';
}
function _pesAba_(b, nome){ var s = b.getSheetByName(nome); if (!s || s.getLastRow() < 2) return [];
  var cab = s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(function(h){ return _hkey(h); });
  return s.getRange(2, 1, s.getLastRow() - 1, cab.length).getValues().map(function(r){ var o = {}; cab.forEach(function(k, i){ if (k && !(k in o)) o[k] = r[i]; }); return o; }); }
function _pesIso_(v){ if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd'); var t = S(v), m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); return t.slice(0, 10); }
function readPesagem(){
  var cfg = pesagemCfg_(), id = _idPlanilha_(cfg.link); if (!id) id = localizarPlanilhaPesagem_();
  var out = { em:Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"), cfg:{ link:cfg.link || '', depara:cfg.depara || {} }, contratos:[], cargas:[], nfas:[], estoque:[] };
  if (!id){ out.aviso = 'planilha da balança não configurada: cole o link em Cadastros → Balança'; return out; }
  var b; try { b = SpreadsheetApp.openById(id); } catch (e) { out.erro = 'não consegui abrir a planilha da balança — compartilhe-a com a conta desta planilha ou confira o link em Cadastros → Balança'; return out; }
  out.nome = b.getName(); out.link = b.getUrl();
  _pesAba_(b, 'Contratos').forEach(function(r){ var cid = S(r.ID); if (!cid) return;
    out.contratos.push({ id:cid, emitente:S(r.EMITENTE), tipoNota:S(r.TIPONOTA), cnpj:_doc_(r.DESTCNPJ), comprador:S(r.DESTNOME), grupo:S(r.GRUPO), produto:S(r.PRODUTO), un:S(r.UNIDADE),
      preco:N(r.VALORUNIT), total:N(r.VOLTOTAL), entregue:N(r.VOLENTREGUE), saldo:N(r.SALDO), safra:S(r.SAFRA), status:S(r.STATUS), liberado:S(r.LIBERADO), criado:_pesIso_(r.CRIADOEM), obs:S(r.OBS) }); });
  var porTicket = {};
  _pesAba_(b, 'NFAs_Emitidas').forEach(function(r){ var tk = S(r.TICKET), num = S(r.NNFA); if (!tk && !num) return;
    var x = { numero:num, ticket:tk, contrato:S(r.CONTRATO), emitente:S(r.EMITENTE), dest:S(r.DESTINATARIO), sacas:N(r.SACAS), data:_pesIso_(r.DATAEMISSAO), drive:S(r.DRIVEURL), kg:N(r.PESOKG) || N(r.SACAS) * 60, xml:S(r.XMLURL) };
    out.nfas.push(x); (porTicket[tk] = porTicket[tk] || []).push(x); });
  // v280: aba Estoque da balança (sacas por safra e cultura: entradas = recepção da colheita, saídas = expedição)
  _pesAba_(b, 'Estoque').forEach(function(r){ var cu = S(r.CULTURA); if (!cu) return;
    out.estoque.push({ safra:S(r.SAFRA), cultura:cu, entradasSc:N(r.ENTRADASSC), saidasSc:N(r.SAIDASSC), saldoSc:N(r.SALDOSC), em:_pesIso_(r.ULTIMAATUALIZACAO) }); });
  _pesAba_(b, 'Pesagem').forEach(function(r){ var tk = S(r.ID); if (!tk) return; var st = S(r.STATUS); if (st.indexOf('Finalizado') < 0) return; var ns = porTicket[tk] || [];
    out.cargas.push({ ticket:tk, data:_pesIso_(r.DATA), contrato:S(r.NUMORDEM), placa:S(r.PLACA), motorista:S(r.MOTORISTA), kg:Math.round(N(r.CARGAT) * 1000), tara:N(r.TARAT), bruto:N(r.BRUTOT),
      nfa:ns.map(function(x){ return x.numero; }).filter(Boolean).join(', '), nfaKg:Math.round(ns.reduce(function(s, x){ return s + x.kg; }, 0)), xml:(ns.map(function(x){ return x.xml; }).filter(Boolean)[0]) || '', autorizada:S(r.NFAAUTORIZADA) === 'Sim' }); });
  return out;
}
// XML das NFAs da balança (coluna XML URL da NFAs_Emitidas) → processarXmlNfe como venda do produtor. Cada arquivo é lido
// uma vez (propriedade NFA_PES_LIDAS); até 25 por busca. A nota entra "a classificar" com TIPO VENDA PRODUTOR.
function _driveIdDe_(u){ var m = S(u).match(/[-\w]{25,}/); return m ? m[0] : ''; }
function capturarNfaPesagem_(passo, res, fimTempo){
  var cfg = pesagemCfg_(), id = _idPlanilha_(cfg.link); if (!id) return 0;
  var b; try { b = SpreadsheetApp.openById(id); } catch (e) { return 0; }
  var s = b.getSheetByName('NFAs_Emitidas'); if (!s || s.getLastRow() < 2) return 0;
  var cab = s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(function(h){ return _hkey(h); }), cX = cab.indexOf('XMLURL'), cN = cab.indexOf('NNFA'); if (cX < 0) return 0;
  var pr = PropertiesService.getScriptProperties(), lidos = {}; try { lidos = JSON.parse(pr.getProperty('NFA_PES_LIDAS') || '{}') || {}; } catch (e) { lidos = {}; }
  var v = s.getRange(2, 1, s.getLastRow() - 1, cab.length).getValues(), n = 0;
  for (var i = 0; i < v.length && n < 25; i++){ var fid = _driveIdDe_(v[i][cX]); if (!fid || lidos[fid]) continue; if (fimTempo()) break;
    var arq = 'NFA ' + (cN >= 0 ? S(v[i][cN]) : '') + ' (balança)';
    try { var txt = _blobTxt(DriveApp.getFileById(fid).getBlob()); var r = passo(function(){ return processarXmlNfe(txt, 'balança'); }); r.arq = arq; res.push(r); }
    catch (e){ res.push({ status:'rejeitada', arq:arq, motivo:String(e) }); }
    lidos[fid] = 1; n++; }
  var ks = Object.keys(lidos); if (ks.length > 3000) ks.slice(0, ks.length - 3000).forEach(function(k){ delete lidos[k]; });
  pr.setProperty('NFA_PES_LIDAS', JSON.stringify(lidos)); return n;
}
// ===== v290 (Fase A): CLASSIFICAÇÃO AUTOMÁTICA DAS NOTAS COM IA =====
// Chave da Anthropic em Propriedades do Script → ANTHROPIC_KEY (igual ao app da balança). Sem chave nada roda e as regras do
// app continuam valendo. A IA só vê o resumo da nota (fornecedor, itens) e listas do próprio app (candidatos do portfólio,
// máquinas, benfeitorias, culturas); devolve JSON com destino, produto, fator, máquina/benfeitoria, cultura e confiança.
// O resultado fica na NFE RECEBIDAS (IA / IA EM) e vai ao app em nfe_lista e nfe (campo ia).
var IA_MODELO = 'claude-haiku-5-5', IA_URL = 'https://api.anthropic.com/v1/messages';
function iaChave_(){ try { return S(PropertiesService.getScriptProperties().getProperty('ANTHROPIC_KEY')); } catch (e) { return ''; } }
function iaParse_(v){ v = S(v); if (!v) return null; try { return JSON.parse(v); } catch (e) { return null; } }
function iaTok_(s){ return S(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^A-Z0-9]+/).filter(function(t){ return t.length >= 3; }); }
function iaCandidatos_(prods, xprod){ var xt = iaTok_(xprod), out = [];
  prods.forEach(function(p){ var pt = iaTok_(p.produto); if (!pt.length) return; var hit = pt.filter(function(t){ return xt.indexOf(t) >= 0; }).length; if (hit) out.push({ s:hit / pt.length + hit / Math.max(1, xt.length), p:p }); });
  out.sort(function(a, b){ return b.s - a.s; }); return out.slice(0, 12).map(function(o){ return o.p; }); }
function nfeItensGs_(txt){ var root = XmlService.parse(txt).getRootElement(), inf = _xfirst(root, 'infNFe'); if (!inf) return [];
  return _xall(inf, 'det').map(function(d, i){ var pr = _xfirst(d, 'prod'), na = d.getAttribute('nItem'), im = _xfirst(d, 'imposto'), ic = im ? _xfirst(im, 'ICMS') : null, nf = function(el, k){ return parseFloat(_xt(el, k)) || 0; };
    return { n:na ? +na.getValue() : i + 1, cprod:_xt(pr, 'cProd'), xprod:_xt(pr, 'xProd'), cfop:_xt(pr, 'CFOP'), ucom:_xt(pr, 'uCom'), qcom:nf(pr, 'qCom'), vun:nf(pr, 'vUnCom'), vprod:nf(pr, 'vProd'),
      vdesc:nf(pr, 'vDesc'), vfrete:nf(pr, 'vFrete'), voutro:nf(pr, 'vOutro'), vipi:im ? nf(_xfirst(im, 'IPI'), 'vIPI') : 0, vst:ic ? nf(ic, 'vICMSST') : 0, vdeson:(ic && _xt(ic, 'indDeduzDeson') === '1') ? nf(ic, 'vICMSDeson') : 0 }; }); }   // v348: mesmos descontos/acréscimos que o app usa no custo real (nfeCustoReal)
var IA_DESTINOS = ['estoque', 'maquina', 'oficina', 'benfeitoria', 'tanque', 'ignorar'], IA_TIPOS = ['compra_insumo', 'venda', 'pecas', 'oficina', 'benfeitoria', 'servico', 'outra'];
var IA_CULTURAS = ['soja', 'milho', 'feijao', 'laranja', 'sorgo', 'trigo', 'algodao', 'arroz', 'girassol', 'braquiaria', 'aveia', 'milheto'];
function nfeIaClassificar_(chave, forcar){
  chave = S(chave); var key = iaChave_(); if (!key) return { ok:false, erro:'IA desligada: falta ANTHROPIC_KEY nas Propriedades do Script', semChave:true };
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave); if (!row) return { ok:false, erro:'nota não encontrada' };
  var o = _rowObj(t, t.s.getRange(row, 1, 1, t.ncol).getValues()[0]), g = function(h){ return o[_hkey(h)]; };
  if (!forcar){ var ant = iaParse_(g('IA')); if (ant) return { ok:true, ia:ant, cache:true }; }
  var fid = S(g('FILE ID')); if (!fid) return { ok:false, erro:'a nota ainda não tem XML' };
  var txt; try { txt = _blobTxt(DriveApp.getFileById(fid).getBlob()); } catch (e) { return { ok:false, erro:'XML inacessível: ' + e }; }
  var n, itens; try { n = nfeLerGs_(txt); itens = nfeItensGs_(txt); } catch (e) { return { ok:false, erro:'XML ilegível: ' + e }; }
  var D = baseRapida_(), prods = (D.produtos || []).filter(function(p){ return p.produto && !/^M[AÁ]QUINA/i.test(p.classe || ''); });   // v431
  var maqs = {}; (D.maquinas || []).forEach(function(m){ if (m.maquina) maqs[S(m.maquina)] = 1; if (m.implemento) maqs[S(m.implemento)] = 1; });
  var benf = {}; try { readManutencao().forEach(function(r){ if (r.destino === 'benfeitoria' && r.maquina) benf[S(r.maquina)] = 1; else if (r.maquina && r.destino !== 'oficina') maqs[S(r.maquina)] = 1; }); } catch (e) {}
  // v443: cadastro do app (MÁQUINAS APP) com marca, modelo, ano e identificação — a IA casa "filtro JD 6110" com a máquina certa
  var maqDet = {}; try { var ma = readMapApp(MAQ_APP_SHEET); Object.keys(ma).forEach(function(k){ var m = ma[k]; if (!m || m.del || !m.nome || m.ativa === false) return; maqs[S(m.nome)] = 1;
    var det = [m.marca, m.modelo, m.ano, m.ident].map(S).filter(Boolean).join(' '); if (det) maqDet[S(m.nome)] = det; }); } catch (e) {}
  var dep = {}; try { var all = readDeParaNfe(); Object.keys(all).forEach(function(k){ var d = all[k]; if (d.cnpj === n.cnpj) dep[d.cprod] = d; }); } catch (e) {}
  var cfg = nfeConfig_(), ehProdutor = cfg.produtores.indexOf(n.cnpj) >= 0, destProdutor = cfg.produtores.indexOf(n.dest) >= 0;
  var linhas = itens.map(function(it){ var c = iaCandidatos_(prods, it.xprod), m = dep[it.cprod];
    return { n:it.n, cprod:it.cprod, descricao:it.xprod, cfop:it.cfop, un:it.ucom, qtd:it.qcom, valor_total:it.vprod,
      candidatos:c.map(function(p){ return p.produto + ' [' + S(p.un) + (p.classe ? ' · ' + p.classe : '') + ']'; }),
      memoria:m ? { destino:m.destino || (m.ignorar ? 'ignorar' : 'estoque'), produto:m.produto || '', fator:m.fator, maquina:m.maquina || '', tipoGasto:m.tipoGasto || '' } : null }; });
  var dados = { fornecedor:n.fornecedor, cnpj_emitente:n.cnpj, destinatario:n.destNome, emitente_e_produtor_da_fazenda:ehProdutor, destinatario_e_produtor_da_fazenda:destProdutor,
    nota_de_entrada_tpNF0:n.tpNF === '0', natureza_operacao:n.natOp || '', valor_nota:n.vNF, tipo_pelo_cfop:n.tipo, itens:linhas, /* v308: sem o CPF do produtor */ maquinas_da_fazenda:Object.keys(maqs).slice(0, 60).map(function(nm){ return maqDet[nm] ? { nome:nm, detalhes:maqDet[nm] } : { nome:nm }; }), benfeitorias_ja_usadas:Object.keys(benf).slice(0, 40), culturas:IA_CULTURAS };
  var system = 'Você classifica notas fiscais (NF-e) de uma fazenda de grãos no Brasil para um sistema de estoque e contabilidade. Responda SOMENTE com JSON válido, sem comentários nem markdown.\n' +
    'Regras: tipo = compra_insumo (insumo agrícola: sementes, fertilizantes, defensivos, corretivos, adjuvantes), venda (a fazenda vende sua produção: soja, milho, feijão, laranja etc.; a nota pode ser emitida pelo produtor ou ser contranota de ENTRADA do comprador), pecas (peça, pneu, óleo, filtro ou serviço de uma máquina), oficina (ferramenta, consumível, EPI de uso geral), benfeitoria (material de construção, cerca, elétrica, hidráulica, obra), servico (serviço sem máquina), outra.\n' +
    'Por item: destino = estoque (insumo que entra no estoque; escolha "produto" EXATAMENTE como um dos candidatos, ou deixe vazio se nenhum candidato for o mesmo produto), maquina (informe "maquina" com o campo "nome" EXATO de um item de maquinas_da_fazenda quando der — use "detalhes" (marca, modelo, ano, identificação) para casar a descrição da peça com a máquina certa, ex.: "filtro JD 6110" → a máquina John Deere 6110; "tipoGasto" entre Peça, Pneu, Óleo/lubrificante, Serviço/mão de obra, Combustível, Frete, Outro), oficina ("tipoGasto" entre Ferramenta, Consumível, EPI, Outro), benfeitoria ("maquina" = nome da benfeitoria, reaproveite benfeitorias_ja_usadas quando for a mesma; "tipoGasto" entre Construção, Reforma, Elétrica, Hidráulica, Outro), tanque (óleo diesel, Arla 32 ou outro combustível a granel para o tanque da fazenda; "tipoGasto" Combustível ou Arla 32), ignorar (palete, embalagem, brinde, frete destacado).\n' +
    'tipo_pelo_cfop é a leitura do CFOP: COMBUSTIVEL = diesel/Arla vão para destino tanque e óleo/graxa para maquina; ATIVO ou CONSERTO = maquina; CONSUMO = oficina; ENERGIA, SERVICO, VASILHAME ou DEMONSTRACAO = ignorar (não é compra de insumo); DEVOLUCAO = confira pela descrição.\n' +
    'fator = quantas unidades do produto do app existem em 1 unidade da nota (ex.: caixa com 10 litros e produto em L → 10; saco de 25 kg e produto em kg → 25; mesma unidade → 1). Se houver "memoria" no item, siga-a salvo erro evidente.\n' +
    'Se tipo = venda, informe "cultura" (uma das culturas) e nos itens use destino "estoque" com produto vazio. confianca de 0 a 1 por item e para a nota; abaixo de 0.75 a pessoa vai conferir.\n' +
    'Formato: {"tipo":"","categoria":"Insumos|Manutenção|Benfeitorias|Venda de grãos|Serviços|Outros","cultura":"","confianca":0.0,"motivo":"frase curta em português","itens":[{"n":1,"destino":"","produto":"","fator":1,"maquina":"","tipoGasto":"","confianca":0.0}]}';
  var payload = { model:IA_MODELO, max_tokens:1800, system:system, messages:[{ role:'user', content:JSON.stringify(dados) }] };
  var resp; try { resp = UrlFetchApp.fetch(IA_URL, { method:'post', contentType:'application/json', headers:{ 'x-api-key':key, 'anthropic-version':'2023-06-01' }, payload:JSON.stringify(payload), muteHttpExceptions:true }); }
  catch (e) { return { ok:false, erro:'IA sem resposta: ' + e }; }
  var code = resp.getResponseCode(), body = resp.getContentText();
  if (code !== 200) return { ok:false, erro:'IA recusou (HTTP ' + code + '): ' + body.slice(0, 160) };
  var ia; try { var j = JSON.parse(body), texto = ((j.content || []).map(function(c){ return c.text || ''; }).join('')).replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim(); ia = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)); }
  catch (e) { return { ok:false, erro:'IA respondeu fora do formato' }; }
  ia = iaSaneia_(ia, itens, prods); ia.em = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'); ia.modelo = IA_MODELO;
  var row2 = _nfeLinha_(t, chave);   // v429: a linha pode ter mudado enquanto a IA respondia
  if (row2) _setCells_(t, row2, { 'IA':JSON.stringify(ia).slice(0, 45000), 'IA EM':new Date() }); else ia.naoGravou = 1;
  return { ok:true, ia:ia };
}
// só aceita o que existe: produto entre os do portfólio, destino/tipo da lista, números válidos
function iaSaneia_(ia, itens, prods){ ia = ia && typeof ia === 'object' ? ia : {}; var nomes = {}; prods.forEach(function(p){ nomes[p.produto] = 1; });
  var out = { tipo:IA_TIPOS.indexOf(S(ia.tipo)) >= 0 ? S(ia.tipo) : 'outra', categoria:S(ia.categoria), cultura:IA_CULTURAS.indexOf(S(ia.cultura).toLowerCase()) >= 0 ? S(ia.cultura).toLowerCase() : '', confianca:Math.max(0, Math.min(1, +ia.confianca || 0)), motivo:S(ia.motivo).slice(0, 240), itens:[] };
  var porN = {}; (ia.itens || []).forEach(function(x){ porN[+x.n] = x; });
  itens.forEach(function(it){ var x = porN[+it.n] || {}, dest = IA_DESTINOS.indexOf(S(x.destino)) >= 0 ? S(x.destino) : 'estoque', prod = S(x.produto); if (!nomes[prod]) prod = '';
    var f = +x.fator; if (!(f > 0)) f = 0; /* v308: 0 = não informou (o app aplica a regra de embalagem) */ var conf = Math.max(0, Math.min(1, +x.confianca || 0)); if (dest === 'estoque' && !prod && out.tipo !== 'venda') conf = Math.min(conf, 0.5);
    out.itens.push({ n:it.n, destino:dest, produto:prod, fator:Math.round(f * 10000) / 10000, maquina:S(x.maquina).slice(0, 80), tipoGasto:S(x.tipoGasto).slice(0, 40), confianca:Math.round(conf * 100) / 100 }); });
  if (out.tipo === 'venda' && !out.cultura) out.confianca = Math.min(out.confianca, 0.5);
  return out; }
// ===== v348: APROVAÇÃO AUTOMÁTICA — nota de rotina vai para EM TRÂNSITO sem ninguém tocar =====
// Decisão pura (testável): passa quando TUDO vale — CONFIG NFE → AUTO APROVAR = SIM · veio de XML (não PDF) · tipo VENDA ·
// destinatário é produtor da fazenda · não é venda do produtor · valor ≤ AUTO VALOR MÁX · IA disse compra_insumo com
// confiança ≥ AUTO CONFIANÇA (nota e cada item) · TODO item tem de-para lembrado deste fornecedor (Ignorar ou produto do
// portfólio) = "fornecedor conhecido" · nenhum item é entrada em dobro (mesmo produto e quantidade por outro emitente em 60 dias).
// Devolve { ok, motivo, itens } — itens no formato do nfeClassifica_ (custo real como o app: nfeCustoReal).
function nfeAutoDecide_(n, itens, ia, dep, cfg, prods, dobro, origem){
  var nao = function(m){ return { ok:false, motivo:m }; };
  if (!cfg.auto) return nao('aprovação automática desligada (CONFIG NFE → AUTO APROVAR)');
  if (/^pdf\b/i.test(S(origem)) && !/\(xml\)/.test(S(origem))) return nao('nota lida de PDF pela IA');
  if (n.tipo !== 'VENDA') return nao('tipo ' + (n.tipo || 'OUTRA') + ' (só venda normal aprova sozinha)');
  if (cfg.produtores.length && cfg.produtores.indexOf(n.dest) < 0) return nao('destinatário fora da lista de produtores');
  if (nfeEhVendaProd_(n, cfg, origem)) return nao('venda do produtor');
  if (n.vNF > cfg.autoMax) return nao('valor acima de R$ ' + cfg.autoMax);
  if (!ia || !Array.isArray(ia.itens)) return nao('sem classificação da IA');
  if (ia.tipo !== 'compra_insumo') return nao('IA viu "' + (ia.tipo || 'outra') + '", não compra de insumo');
  var min = (N(cfg.autoConf) || 90) / 100; if (+ia.confianca < min) return nao('IA com ' + Math.round((+ia.confianca || 0) * 100) + '% (mínimo ' + Math.round(min * 100) + '%)');
  var un = {}; (prods || []).forEach(function(p){ if (p.produto) un[p.produto] = S(p.un); });
  var out = [], novos = [], temDep = Object.keys(dep || {}).length > 0;
  for (var i = 0; i < itens.length; i++){ var it = itens[i], d = (dep || {})[it.cprod], x = (ia.itens || []).filter(function(y){ return +y.n === +it.n; })[0] || {};
    if (!d){ novos.push(it.xprod); continue; }
    if (d.ignorar){ out.push({ n:it.n, cprod:it.cprod, xprod:it.xprod, cfop:it.cfop, ucom:it.ucom, qcom:it.qcom, produto:'', fator:1, qtd:0, un:'', custo:0, ignorar:true, dest:'', maq:'' }); continue; }
    if (+x.confianca < min) return nao('item "' + it.xprod + '" com IA ' + Math.round((+x.confianca || 0) * 100) + '%');
    if (d.destino && d.destino !== 'estoque') return nao('item "' + it.xprod + '" vai para ' + d.destino + ' (apropriação precisa de pessoa)');
    if (!d.produto || !(d.produto in un)){ novos.push(it.xprod); continue; }
    var f = N(d.fator) || 1, q = Math.round(it.qcom * f * 10000) / 10000; if (!(q > 0)) return nao('item "' + it.xprod + '" sem quantidade');
    var custo = (it.vprod - (it.vdesc || 0) - (it.vdeson || 0) + (it.vfrete || 0) + (it.voutro || 0) + (it.vipi || 0) + (it.vst || 0)) / q;
    out.push({ n:it.n, cprod:it.cprod, xprod:it.xprod, cfop:it.cfop, ucom:it.ucom, qcom:it.qcom, produto:d.produto, fator:f, qtd:q, un:un[d.produto], custo:Math.round(custo * 10000) / 10000, ignorar:false, dest:'estoque', maq:'' }); }
  if (novos.length) return nao(temDep ? 'item novo para este fornecedor: ' + novos.join(', ').slice(0, 120) : 'fornecedor novo (sem de-para lembrado)');
  var usados = out.filter(function(o){ return !o.ignorar; }); if (!usados.length) return nao('todos os itens marcados Ignorar');
  var dob = dobro ? dobro(usados) : ''; if (dob) return nao('entrada em dobro: ' + dob);
  return { ok:true, motivo:'fornecedor conhecido · ' + usados.length + ' item(ns) pelo de-para · IA ' + Math.round((+ia.confianca || 0) * 100) + '%', itens:out };
}
// entrada em dobro vista pela planilha: outra nota (RECEBIDA / EM TRÂNSITO) de OUTRO emitente, emitida até 60 dias antes ou depois,
// com o mesmo PRODUTO APP e a mesma QTD APP (±1%) nos NFE ITENS. Devolve texto do primeiro caso ou ''.
function nfeDobroGs_(n, usados){
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), s = t.s, last = s.getLastRow(); if (last < 2) return '';
  var d0 = new Date(S(n.emissao).slice(0, 10) + 'T12:00:00'), cand = {};
  s.getRange(2, 1, last - 1, t.ncol).getValues().forEach(function(r){ var st = S(r[t.col('STATUS')]).toUpperCase(); if (st !== 'RECEBIDA' && st !== 'EM TRÂNSITO') return;
    if (S(r[t.col('CNPJ EMITENTE')]) === S(n.cnpj) || S(r[t.col('CHAVE')]) === S(n.chave)) return;
    var em = r[t.col('EMISSÃO')], dd = em instanceof Date ? Math.abs((em - d0) / 864e5) : 999; if (dd > 60) return;
    cand[S(r[t.col('CHAVE')])] = { nNF:S(r[t.col('Nº')]), forn:S(r[t.col('FORNECEDOR')]) }; });
  if (!Object.keys(cand).length) return '';
  var hit = '';
  _ler_(NFE_ITENS_SHEET, NFE_ITENS_COLS).some(function(i){ var c = cand[S(i['CHAVE'])]; if (!c) return false; var p = S(i['PRODUTO APP']), q = N(i['QTD APP']); if (!p || !(q > 0)) return false;
    var u = usados.filter(function(x){ return x.produto === p && Math.abs(x.qtd - q) <= q * 0.01 + 1e-6; })[0]; if (!u) return false;
    hit = p + ' ' + q + ' já entrou pela NF ' + c.nNF + ' de ' + c.forn; return true; });
  return hit;
}
// roda na captura para cada nota NOVA depois da IA: lê a linha, o XML, a IA, o de-para e decide. Aprovada → nfeClassifica_
// (EM TRÂNSITO + itens + títulos) com OBS "🤖 aprovada automaticamente: …". Recusada com AUTO APROVAR ligado → OBS
// "não aprovou sozinha: motivo" (só se a OBS estiver vazia), para o cartão do app explicar.
function nfeAutoAprova_(chave){
  chave = S(chave); var cfg = nfeConfig_(); if (!cfg.auto) return { ok:false, motivo:'desligada' };
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), row = _nfeLinha_(t, chave); if (!row) return { ok:false, motivo:'nota não encontrada' };
  var o = _rowObj(t, t.s.getRange(row, 1, 1, t.ncol).getValues()[0]), g = function(h){ return o[_hkey(h)]; };
  if (S(g('STATUS')).toUpperCase() !== 'A CLASSIFICAR') return { ok:false, motivo:'status ' + S(g('STATUS')) };
  var fid = S(g('FILE ID')); if (!fid) return { ok:false, motivo:'sem XML' };
  var txt, n, itens; try { txt = _blobTxt(DriveApp.getFileById(fid).getBlob()); n = nfeLerGs_(txt); itens = nfeItensGs_(txt); } catch (e) { return { ok:false, motivo:'XML ilegível: ' + e }; }
  var dep = {}; try { var all = readDeParaNfe(); Object.keys(all).forEach(function(k){ var d = all[k]; if (d.cnpj === n.cnpj) dep[d.cprod] = d; }); } catch (e) {}
  var prods = []; try { prods = (baseRapida_().produtos || []).filter(function(p){ return p.produto && !/^M[AÁ]QUINA/i.test(p.classe || ''); }); } catch (e) {}   // v431
  var r = nfeAutoDecide_(n, itens, iaParse_(g('IA')), dep, cfg, prods, function(us){ return nfeDobroGs_(n, us); }, S(g('ORIGEM')));
  if (r.ok){ var c = nfeClassifica_({ chave:chave, status:'EM TRÂNSITO', por:'auto', itens:r.itens, dups:[], pag:[], obs:'🤖 aprovada automaticamente: ' + r.motivo });
    if (c && c.erro) return { ok:false, motivo:'planilha recusou: ' + c.erro }; return r; }
  if (!S(g('OBS'))) _setCells_(t, row, { 'OBS':'não aprovou sozinha: ' + r.motivo });
  return r;
}
// ---- FASE 5: divergências na conferência (aba PENDÊNCIAS RECEBIMENTO) ----
var NFE_PEND_SHEET = 'PENDÊNCIAS RECEBIMENTO';
var NFE_PEND_COLS = ['ID','CHAVE','Nº','FORNECEDOR','PRODUTO','TIPO','QTD','UN','FICOU NA FAZENDA','FOTO','CONFERIDO POR','DATA','STATUS','SOLUÇÃO','OBS'];
// grava as divergências de um recebimento (reenviar o mesmo recebimento troca as ABERTAS, não duplica)
function nfeGravaPendencias_(chave, r, t, row){
  var lista = r.pendencias || []; var ps = sheetCols_(NFE_PEND_SHEET, NFE_PEND_COLS), s = ps.s, last = s.getLastRow();
  if (last >= 2){ var v = s.getRange(2,1,last-1,ps.ncol).getValues();
    var apagar = []; for (var i = 0; i < v.length; i++) if (S(v[i][ps.col('CHAVE')]) === chave && S(v[i][ps.col('STATUS')]).toUpperCase() === 'ABERTA') apagar.push(i + 2);
    _delLinhas_(s, apagar); }
  if (!lista.length) return 0;
  var nNF = S(t.s.getRange(row, t.col('Nº') + 1).getValue()), forn = S(t.s.getRange(row, t.col('FORNECEDOR') + 1).getValue()), hoje = new Date();
  _appendRowsByHeader_(ps, lista.map(function(pd){ return { 'ID':chave + '-' + S(pd.n) + '-' + S(pd.tipo).toUpperCase(), 'CHAVE':chave, 'Nº':nNF, 'FORNECEDOR':forn, 'PRODUTO':S(pd.produto),
      'TIPO':S(pd.tipo).toUpperCase(), 'QTD':N(pd.qtd), 'UN':S(pd.un), 'FICOU NA FAZENDA':pd.ficou ? 'SIM' : '', 'FOTO':S(pd.foto),
      'CONFERIDO POR':S(r.por) || 'app', 'DATA':hoje, 'STATUS':'ABERTA', 'OBS':S(pd.obs) }; }));
  return lista.length;
}
// pendência aberta/cobrada continua abatendo o "a comprar" (falta, avaria, troca); avaria que ficou = saldo avariado
function nfePendEstados_(out, add){
  if (!sh(NFE_PEND_SHEET)) return;
  _ler_(NFE_PEND_SHEET, NFE_PEND_COLS).forEach(function(p){ var st = S(p['STATUS']).toUpperCase(), tp = S(p['TIPO']).toUpperCase();
    if (st === 'RESOLVIDA') return;
    if (['FALTA','AVARIA','TROCADO'].indexOf(tp) >= 0) add(out.pendencias, S(p['PRODUTO']), N(p['QTD']));
    if (tp === 'AVARIA' && S(p['FICOU NA FAZENDA'])) add(out.avariado, S(p['PRODUTO']), N(p['QTD'])); });
}
function nfePendenciasLista_(status){
  var quer = S(status || 'ABERTA,COBRADA').toUpperCase().split(',').map(S), out = [];
  if (!sh(NFE_PEND_SHEET)) return { ok:true, pendencias:[] };
  _ler_(NFE_PEND_SHEET, NFE_PEND_COLS).forEach(function(p){ var st = S(p['STATUS']).toUpperCase();
    if (quer.indexOf(st) < 0 && quer.indexOf('TODAS') < 0) return;
    out.push({ id:S(p['ID']), chave:S(p['CHAVE']), nNF:S(p['Nº']), fornecedor:S(p['FORNECEDOR']), produto:S(p['PRODUTO']), tipo:S(p['TIPO']), qtd:N(p['QTD']), un:S(p['UN']),
      ficou:!!S(p['FICOU NA FAZENDA']), foto:S(p['FOTO']), por:S(p['CONFERIDO POR']), data:_fmtD(p['DATA']), status:st, solucao:S(p['SOLUÇÃO']), obs:S(p['OBS']) }); });
  return { ok:true, pendencias:out };
}
// escritório acompanha a pendência: ABERTA → COBRADA → RESOLVIDA (solução: REPOSIÇÃO / DESCONTO / DEVOLUÇÃO)
function nfePendencia_(u){
  var ps = sheetCols_(NFE_PEND_SHEET, NFE_PEND_COLS), row = 0, last = ps.s.getLastRow();
  if (last >= 2){ var v = ps.s.getRange(2, ps.col('ID') + 1, last - 1, 1).getValues(); for (var i = 0; i < v.length; i++) if (S(v[i][0]) === S(u.id)){ row = i + 2; break; } }
  if (!row) return { rows:0, erro:'pendência não encontrada' };
  var vals = {}; if (u.status) vals['STATUS'] = S(u.status).toUpperCase(); if (u.solucao != null) vals['SOLUÇÃO'] = S(u.solucao).toUpperCase(); if (u.obs != null) vals['OBS'] = S(u.obs);
  _setCells_(ps, row, vals); return { rows:1 };
}
// foto da divergência/canhoto → pasta NFe/Fotos (link fica na pendência)
function nfeFoto_(f){
  var cfg = nfeConfig_(); if (!cfg.pasta || !f || !f.b64) return { url:'' };
  var pasta = _pasta(DriveApp.getFolderById(cfg.pasta), 'Fotos');
  var blob = Utilities.newBlob(Utilities.base64Decode(S(f.b64)), S(f.mime) || 'image/jpeg', S(f.nome) || ('foto-' + Date.now() + '.jpg'));
  var file = pasta.createFile(blob); return { url:file.getUrl(), id:file.getId() };
}
// resumo SEM dados da nota (só contagens) — vai no puxar normal, para o contador do app
function nfeResumo_(){ var s = sh(NFE_IDX_SHEET), out = { aClassificar:0, alertas:0, pendAbertas:0, porProdutor:{}, transitoParado:[], armazemSaiu:[], autoHoje:0, autoOn:false }; if (!s) return out;   // v348: por CPF, trânsito parado, armazém, auto
  var t = sheetCols_(NFE_IDX_SHEET, NFE_IDX_COLS), last = s.getLastRow(); if (last < 2) return out;
  var cfg = nfeConfig_(), dias = N(cfg.transitoDias) || 7, hoje = new Date(), hojeS = Utilities.formatDate(hoje, tz_(), 'yyyy-MM-dd'); out.autoOn = !!cfg.auto;
  s.getRange(2,1,last-1,t.ncol).getValues().forEach(function(r){ var st = S(r[t.col('STATUS')]).toUpperCase(), prod = _doc_(r[t.col('PRODUTOR')]), obs = S(r[t.col('OBS')]);
    if (st === 'A CLASSIFICAR'){ out.aClassificar++; if (prod) out.porProdutor[prod] = (out.porProdutor[prod] || 0) + 1; }
    if (st === 'EM TRÂNSITO'){ out.emTransito = (out.emTransito || 0) + 1; var cl = r[t.col('CLASSIFICADA EM')], dd = cl instanceof Date ? Math.floor((hoje - cl) / 864e5) : -1;
      var base = { chave:S(r[t.col('CHAVE')]), nNF:S(r[t.col('Nº')]), fornecedor:S(r[t.col('FORNECEDOR')]), produtor:prod };
      if (obs.indexOf('🤖 aprovada automaticamente') === 0 && cl instanceof Date && Utilities.formatDate(cl, tz_(), 'yyyy-MM-dd') === hojeS) out.autoHoje++;
      if (dd >= dias && out.transitoParado.length < 20){ base.dias = dd; out.transitoParado.push(base); }
      else if (obs.indexOf('🚛') === 0 && out.armazemSaiu.length < 20){ base.obs = obs.slice(0, 160); out.armazemSaiu.push(base); } }
    if (obs.indexOf('⚠') === 0) out.alertas++; });   // v292: emTransito p/ o checklist do fechamento
  out.contratosParados = nfeContratos_().filter(function(c){ return c.parado; }).length;
  if (sh(NFE_PEND_SHEET)) out.pendAbertas = _ler_(NFE_PEND_SHEET, NFE_PEND_COLS).filter(function(p){ return S(p['STATUS']).toUpperCase() === 'ABERTA'; }).length;
  try { out.pasta = nfePastaSaude_(); } catch (e) {}   // v442: saúde da pasta (rejeitados, erros, gatilho) → sino do app
  return out; }

// SAÍDA de estoque por recomendação APROVADA (o app envia na aprovação). Idempotente pelo id:
// reprovar/reabrir envia itens vazio e limpa as linhas dessa recom, sem afetar as outras.
function writeSaida(sd){
  var itens = (sd && sd.itens) || [], n = 0;
  if (!sd || !sd.id) return { rows:0 };
  movDeleteBySource(sd.id);                            // limpa saídas anteriores dessa recom
  var when = new Date();
  if (sd.data && /^\d{4}-\d{2}-\d{2}/.test(String(sd.data))) when = new Date(String(sd.data).slice(0,10) + 'T12:00:00');
  var origem = (S(sd.origem) || ('Recom' + (sd.talhao ? ' · ' + S(sd.talhao) : ''))) + ' [#' + S(sd.id) + ']', rows = [], loc = _localNorm_(sd.local) || ESTOQUE_PADRAO_;   // v316: devolução ao fornecedor usa origem própria · v360: estoque de baixa do talhão
  for (var i = 0; i < itens.length; i++){ var it = itens[i];
    if (!S(it.produto) || !(N(it.real) > 0)) continue;
    var vt = _vt_(it.custo, it.real);   // v272: custo médio na data da aplicação (calculado pelo app)
    rows.push([when, 'SAÍDA', T_(it.produto), T_(it.un), N(it.real), T_(origem), T_(sd.operador), vt[0], vt[1], loc]); }
  return { rows:movAppendRows_(rows) };   // 1 escrita (antes: 1 por produto)
}
function retornosSheet(){
  var s = ss().getSheetByName(RETORNOS_SHEET);
  if (!s){ s = ss().insertSheet(RETORNOS_SHEET);
    s.appendRow(['DATA/HORA','RECOM_ID','TALHÃO','OPERADOR','PRODUTO','UN','PLANEJADO','UTILIZADO','OBS']);
    s.setFrozenRows(1);
  }
  return s;
}
function readRetornos(){
  var s = ss().getSheetByName(RETORNOS_SHEET); if (!s) return [];
  var last = s.getLastRow(); if (last < 2) return [];
  var v = s.getRange(2, 1, last - 1, 13).getValues(), out = [];
  for (var i = 0; i < v.length; i++){
    var r = v[i], id = S(r[1]); if (!id) continue;
    out.push({ ts:(r[0] instanceof Date)?r[0].getTime():N(r[0]), id:id, talhao:S(r[2]), operador:S(r[3]),
      produto:S(r[4]), un:S(r[5]), plan:N(r[6]), real:N(r[7]), obs:S(r[8]), i:(r[9] === '' || r[9] == null) ? null : N(r[9]),
      tanques:N(r[10]), area:N(r[11]), parcial:N(r[12]) === 1 });   // v476: baixa parcial (tanques / área feitos nesta etapa)
  }
  return out;
}
/* --------- LINK CURTO das recomendações (PDF / QR Code) ---------
   O link longo leva a recomendação inteira dentro dele (mais de 1.000 caracteres) e alguns
   visualizadores de PDF não abrem. O app grava a recomendação aqui (aba "RECOM LINKS",
   ID | JSON | ATUALIZADO) e o link fica só retorno.html?s=<implantação>&r=<id>; a página do
   operador busca o resto em ?acao=recom&id=<id>. Regravar o mesmo id substitui a linha. */
var RECLINK_SHEET = 'RECOM LINKS';
function writeRecomLink_(p){
  var id = S(p && p.id); if (!id || !p.d) return { rows:0, erro:'link sem id' };
  var b = ss(), s = b.getSheetByName(RECLINK_SHEET);
  if (!s){ s = b.insertSheet(RECLINK_SHEET); s.getRange(1,1,1,3).setValues([['ID','JSON','ATUALIZADO']]); try { s.setFrozenRows(1); } catch(e){} }
  var last = s.getLastRow(), row = 0;
  if (last >= 2){ var ids = s.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++){ if (S(ids[i][0]) === id){ row = 2 + i; break; } } }
  if (!row) row = _novaLinha_(s);
  s.getRange(row, 1, 1, 3).setValues([[T_(id), JSON.stringify(p.d), new Date()]]);
  return { rows:1 };
}
function readRecomLink_(id){
  id = S(id); var s = ss().getSheetByName(RECLINK_SHEET); if (!id || !s || s.getLastRow() < 2) return null;
  var v = s.getRange(2, 1, s.getLastRow() - 1, 1).getValues();   // só a coluna dos ids (os JSON são grandes)
  for (var i = v.length - 1; i >= 0; i--){ if (S(v[i][0]) === id){ try { return JSON.parse(s.getRange(i + 2, 2).getValue()); } catch(e){ return null; } } }
  return null;
}

function writeRetorno(ret){
  if (!ret || !S(ret.id) || !readRecomLink_(ret.id)) return { rows:0, erro:'recomendação não encontrada' };   // v311: a URL /exec é pública — só aceita retorno de uma recomendação que existe
  ret.obs = S(ret.obs).slice(0, 500); ret.operador = S(ret.operador).slice(0, 80); ret.talhao = S(ret.talhao).slice(0, 40);
  var s = retornosSheet(), when = new Date(), itens = ((ret && ret.itens) || []).slice(0, 200), rows = [];
  if (!S(s.getRange(1, 10).getValue())) s.getRange(1, 10).setValue('LINHA');
  if (!S(s.getRange(1, 11).getValue())) s.getRange(1, 11, 1, 3).setValues([['TANQUES', 'ÁREA (ha)', 'PARCIAL']]);   // v476 (Code.gs m): baixa parcial
  var parcial = (ret.parcial === true || ret.parcial === 1 || ret.parcial === '1') ? 1 : 0, tq = N(ret.tanques), ar = N(ret.area);
  for (var i = 0; i < itens.length; i++){
    var it = itens[i];
    rows.push([when, T_(ret.id), T_(ret.talhao), T_(ret.operador), T_(it.produto), T_(it.un), N(it.plan), N(it.real), T_(ret.obs), (it.i == null || it.i === '') ? '' : N(it.i), tq, ar, parcial]);
  }
  if (!rows.length) rows.push([when, T_(ret.id), T_(ret.talhao), T_(ret.operador), '', '', 0, 0, T_(ret.obs), '', tq, ar, parcial]);
  var r0 = _novaLinha_(s);   // 1ª linha livre (cria se faltar); o resto abaixo:
  var falta = r0 + rows.length - 1 - s.getMaxRows(); if (falta > 0) s.insertRowsAfter(s.getMaxRows(), falta);
  s.getRange(r0, 1, rows.length, 13).setValues(rows);   // 1 escrita para a baixa inteira (v476: 13 colunas)
  // A SAÍDA de estoque NÃO é lançada aqui: o retorno do operador é só a informação do volume.
  // A baixa no estoque é lançada quando o Adm APROVA a recomendação (writeSaida), ponto único
  // de commit — assim não conta duas vezes e sincroniza entre aparelhos.
  return { rows:rows.length };
}

/* --------- MÓDULO PREÇOS (composição de preços por safra do app) ---------
   Guarda numa aba "PREÇOS APP" (criada automaticamente) uma tabela legível:
   SAFRA | TIPO(REF/ITEM) | EMPRESA | CLASSE | PRODUTO | VISTA_RS | PRAZO_RS | PCT_VISTA | PCT_PRAZO
   REF  = 1 produto de referência por classe (preço à vista/à prazo).
   ITEM = produto do portfólio (% em relação à referência da classe; em PORCENTAGEM).
   O app envia o objeto inteiro ({__precos:{...}}) e regravamos a aba (fonte da verdade). */
var PRECOS_SHEET = 'PREÇOS APP';
// ID da planilha PERMANENTE "Banco de Preços" (guarda os portfólios ano a ano,
// independente do planejamento, que é trocado a cada safra). Deixe '' para usar
// a própria planilha de planejamento (comportamento antigo). NÃO mude ao criar
// um planejamento novo: assim o histórico de preços é sempre o mesmo.
var PRECOS_DB_ID = '1-pNApvSfw9oUbfec5Tm7g-DEh9xCgupAEpjsZp7EBKg';
function _precosDbId_(){ var v = ''; try { v = S(configAppMapa_()['BANCO PRECOS']); } catch (e) {} var m = v.match(/\/d\/([a-zA-Z0-9_-]{20,})/); if (m) return m[1]; if (v && !/^https?:/i.test(v)) return v; return PRECOS_DB_ID; }   // v311: CONFIG APP → BANCO PRECOS
function precosSS(){ var id = _precosDbId_(); if (id){ try { return SpreadsheetApp.openById(id); } catch(e){} } return ss(); }
function precosSheet(){ var b = precosSS(), s = b.getSheetByName(PRECOS_SHEET); if (!s) s = b.insertSheet(PRECOS_SHEET); return s; }
// v334: cada linha leva ATUALIZADO (carimbo _u do aparelho que mexeu) e STATUS ('EXCLUÍDO' = lápide). Os registros
// excluídos VOLTAM no pacote (del:true) para os outros aparelhos apagarem também; o app os ignora na tela.
function _prKey_(s){ return String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim(); }
function readPrecosSheet(){
  var s = precosSS().getSheetByName(PRECOS_SHEET); if (!s) return { safras:{} };
  var last = s.getLastRow(); if (last < 2) return { safras:{} };
  var ncol = Math.min(12, s.getLastColumn());                         // 10ª = UN, 11ª = ATUALIZADO, 12ª = STATUS (retrocompatível)
  var v = s.getRange(2, 1, last - 1, ncol).getValues(), safras = {};
  for (var i = 0; i < v.length; i++){
    var r = v[i], safra = S(r[0]), tipo = S(r[1]).toUpperCase();
    if (!safra) continue;
    var sf = safras[safra] || (safras[safra] = { refs:[], itens:[] });
    var u = (typeof r[10] === 'number') ? r[10] : (parseFloat(r[10]) || 0), del = /EXCLU/i.test(S(r[11]));   // carimbo em ms (sem passar pelo N: número grande)
    if (tipo === 'REF'){
      if (!S(r[3]) && !S(r[4])) continue;
      var rf = { classe:S(r[3]), produto:S(r[4]), vista:N(r[5]), prazo:N(r[6]) }; if (u) rf._u = u; if (del) rf.del = true;
      sf.refs.push(rf);
    } else if (tipo === 'ITEM'){
      if (!S(r[4]) && !S(r[3])) continue;
      var dv = (r[5] === '' || r[5] == null) ? null : N(r[5]);         // preço à vista direto
      var dz = (r[6] === '' || r[6] == null) ? null : N(r[6]);         // preço a prazo direto
      var pv = (r[7] === '' || r[7] == null) ? null : N(r[7]) / 100;   // % -> fator
      var pp = (r[8] === '' || r[8] == null) ? null : N(r[8]) / 100;
      var it = { empresa:S(r[2]), classe:S(r[3]), produto:S(r[4]), un:S(r[9]||''), precoVista:dv, precoPrazo:dz, pct:pv, pctPrazo:pp }; if (u) it._u = u; if (del) it.del = true;
      sf.itens.push(it);
    }
  }
  return { safras:safras };
}
// v334: MESCLA por registro (antes regravava a lista inteira: dois aparelhos cadastrando, o último apagava o do outro).
// Regra: por safra, item pela chave do PRODUTO e referência por CLASSE|PRODUTO; quem tem _u maior vence; registro que só a
// planilha tem continua; exclusão só por lápide (excl do app: {chave: carimbo}) ou del:true. Lápides somem depois de 120 dias.
function writePrecosSheet(precos){
  var s = precosSheet(), cur = readPrecosSheet().safras, inc = (precos && precos.safras) || {}, agora = Date.now(), velho = agora - 120 * 86400000;
  var mapas = {};   // safra -> { refs:{k:rec}, itens:{k:rec} }
  var mp = function(nm){ return mapas[nm] || (mapas[nm] = { refs:{}, itens:{} }); };
  var kRef = function(r){ return _prKey_(r.classe) + '|' + _prKey_(r.produto); }, kIt = function(it){ return _prKey_(it.produto); };
  Object.keys(cur).forEach(function(nm){ var m = mp(nm); (cur[nm].refs || []).forEach(function(r){ var k = kRef(r); if (k !== '|') m.refs[k] = r; }); (cur[nm].itens || []).forEach(function(it){ var k = kIt(it); if (k) m.itens[k] = it; }); });
  var mescla = function(dest, rec, k){ var c = dest[k], iu = +rec._u || 0, cu = c ? (+c._u || 0) : 0;
    if (!c){ dest[k] = rec; return; }
    if (iu > cu || (iu === cu && !rec.del)) dest[k] = rec;                       // mais novo vence; empate: o vivo vence a lápide
  };
  Object.keys(inc).forEach(function(nm){ var sf = inc[nm] || {}, m = mp(nm);
    (sf.refs || []).forEach(function(r){ var k = kRef(r); if (k !== '|') mescla(m.refs, r, k); });
    (sf.itens || []).forEach(function(it){ var k = kIt(it); if (k) mescla(m.itens, it, k); });
    var ex = sf.excl || {};                                                     // lápides do app: {chave: carimbo}
    Object.keys(ex.itens || {}).forEach(function(k){ var ts = +ex.itens[k] || 0, c = m.itens[k]; if (!c || ts >= (+c._u || 0)) m.itens[k] = { produto:(c && c.produto) || k, classe:(c && c.classe) || '', empresa:(c && c.empresa) || '', del:true, _u:ts || agora }; });
    Object.keys(ex.refs || {}).forEach(function(k){ var ts = +ex.refs[k] || 0, c = m.refs[k], p = k.split('|'); if (!c || ts >= (+c._u || 0)) m.refs[k] = { classe:(c && c.classe) || p[0], produto:(c && c.produto) || p[1] || '', del:true, _u:ts || agora }; });
  });
  var rows = [['SAFRA','TIPO','EMPRESA','CLASSE','PRODUTO','VISTA_RS','PRAZO_RS','PCT_VISTA','PCT_PRAZO','UN','ATUALIZADO','STATUS']], vivos = 0;
  Object.keys(mapas).sort().forEach(function(nm){ var m = mapas[nm];
    Object.keys(m.refs).sort().forEach(function(k){ var r = m.refs[k]; if (r.del && (+r._u || 0) < velho) return; if (!r.del) vivos++;
      rows.push([T_(nm), 'REF', '', T_(r.classe), T_(r.produto), r.del || r.vista == null ? '' : N(r.vista), r.del || r.prazo == null ? '' : N(r.prazo), '', '', '', +r._u || '', r.del ? 'EXCLUÍDO' : '']); });
    Object.keys(m.itens).sort().forEach(function(k){ var it = m.itens[k]; if (it.del && (+it._u || 0) < velho) return; if (!it.del) vivos++;
      rows.push([T_(nm), 'ITEM', T_(it.empresa), T_(it.classe), T_(it.produto),
        (it.del || it.precoVista == null || it.precoVista === '') ? '' : N(it.precoVista),
        (it.del || it.precoPrazo == null || it.precoPrazo === '') ? '' : N(it.precoPrazo),
        (it.del || it.pct == null) ? '' : N(it.pct * 100), (it.del || it.pctPrazo == null) ? '' : N(it.pctPrazo * 100), S(it.un || ''), +it._u || '', it.del ? 'EXCLUÍDO' : '']); });
  });
  regrava_(s, rows, 12);
  try { s.setFrozenRows(1); } catch (e) {}
  return { rows: vivos };
}
// Aba plana "PREÇOS" na PRÓPRIA planilha do planejamento: PRODUTO | À VISTA | A PRAZO | SAFRA.
// É a lista que o PORTIFÓLIO busca por VLOOKUP LOCAL (sem IMPORTRANGE — mais robusto).
// Grava também no Banco (histórico permanente), mas o VLOOKUP do PORTIFÓLIO usa a local.
function writeFlatPrecos(list, safra){
  writeFlatPrecosEm(ss(), list, safra);                       // local (planejamento) — é a que o PORTIFÓLIO usa
  if (_precosDbId_()){ try { writeFlatPrecosEm(precosSS(), list, safra); } catch(e){} }   // cópia no Banco (histórico)
  try { escreveUnPortifolio(list); } catch(e){}               // a unidade do módulo Preços acompanha na planilha (PORTIFÓLIO UN)
  var rel = 0; try { rel = religarPrecosDe_(list); } catch(e){}   // v406: VALOR digitado à mão nos produtos publicados volta a ser fórmula
  return { rows: (list||[]).length, religados: rel };
}
// v406: nas linhas do PORTIFÓLIO cujo produto está na lista publicada, se a célula VALOR (col S) NÃO tem fórmula
// (foi digitada à mão — ex.: produto incluído direto na planilha), escreve a fórmula de busca na aba PREÇOS.
// Só mexe nos produtos publicados: nenhum preço vira 0 por falta de cadastro. Devolve quantas células religou.
function religarPrecosDe_(list){
  var P = ss().getSheetByName('PORTIFÓLIO'); if (!P) return 0;
  var pub = {}; (list || []).forEach(function(it){ var k = S(it.p).toUpperCase(); if (k) pub[k] = 1; });
  var last = P.getLastRow(); if (last < 4) return 0;
  var nn = last - 3, nomes = P.getRange(4, 3, nn, 1).getValues(), forms = P.getRange(4, 19, nn, 1).getFormulas(), n = 0;
  for (var i = 0; i < nn; i++){ var nm = S(nomes[i][0]).toUpperCase(); if (!nm || !pub[nm] || S(forms[i][0])) continue;
    P.getRange(4 + i, 19).setFormula(precoFormula(4 + i)); n++; }
  if (n) try { SpreadsheetApp.flush(); } catch(e){}
  return n;
}
function writeFlatPrecosEm(b, list, safra){
  var s = b.getSheetByName('PREÇOS'); if (!s) s = b.insertSheet('PREÇOS');
  // A..D usados pelo VLOOKUP do PORTIFÓLIO (A:B); UN vai na coluna E (não quebra a fórmula).
  var rows = [['PRODUTO', 'À VISTA', 'A PRAZO', 'SAFRA', 'UN']];
  (list || []).forEach(function(it){
    rows.push([T_(it.p), (it.v == null || it.v === '') ? '' : N(it.v), (it.z == null || it.z === '') ? '' : N(it.z), T_(safra), T_(it.u || '')]);
  });
  regrava_(s, rows, 5);
  try { s.setFrozenRows(1); } catch (e) {}
  return { rows: rows.length - 1 };
}
// leva a unidade publicada (módulo Preços) para a coluna UN (F) do PORTIFÓLIO, casando pelo produto.
// Só grava quando a unidade vem preenchida — não apaga o que já existe.
function escreveUnPortifolio(list){
  var P = ss().getSheetByName('PORTIFÓLIO'); if (!P) return;
  var last = P.getLastRow(); if (last < 4) return;
  var n = last - 3;
  var byName = {};
  (list || []).forEach(function(it){ var k = S(it.p).trim().toUpperCase(); if (k && S(it.u)) byName[k] = S(it.u); });
  var prod = P.getRange(4, 3, n, 1).getValues();   // C = produto
  var un = P.getRange(4, 6, n, 1).getValues();     // F = UN
  var dirty = false;
  for (var i = 0; i < n; i++){ var k = S(prod[i][0]).trim().toUpperCase();
    if (k && byName[k] && S(un[i][0]) !== byName[k]){ un[i][0] = byName[k]; dirty = true; } }
  if (dirty) P.getRange(4, 6, n, 1).setValues(un);
}

// mapa das colunas da tabela do talhão, detectado pelo cabeçalho (linha 9), 0-based.
// Suporta o layout NOVO (igual ao app) e o ORIGINAL (retrocompatível: Classe=B, Produto=C, Un=F, Dose=I).
// data -> "yyyy-mm-dd" (aceita célula de data, "dd/mm/yyyy" ou ISO); vazio se não for data
function dateISO(v){
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');   // no fuso da planilha
  var s = S(v); if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
  var b = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (b) return b[3] + '-' + (b[2].length < 2 ? '0' : '') + b[2] + '-' + (b[1].length < 2 ? '0' : '') + b[1];
  return '';
}
// "yyyy-mm-dd" -> Date (meio-dia local, p/ não virar o dia anterior por fuso) ou null
function parseISODate(v){ var m = S(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0) : null; }
// valor (col B) da linha do resumo cujo rótulo (col A) contém `label`, procurando nas linhas r0..r1
function resumoVal(vals, r0, r1, label){
  for (var L = r0; L <= r1; L++){ var rr = vals[L - 1]; if (rr && S(rr[0]).toUpperCase().indexOf(label) >= 0) return rr[1]; }
  return '';
}
// nº da linha do resumo (a partir de `base`, até 6 linhas) cujo rótulo contém `label`; 0 se não existir
function resumoLabelRow(vals, base, label){
  for (var L = base; L <= base + 6 && L <= vals.length; L++){ var rr = vals[L - 1]; if (rr && S(rr[0]).toUpperCase().indexOf(label) >= 0) return L; }
  return 0;
}
// insere UM bloco novo de operação (BLK linhas: cabeçalho + itens, com as fórmulas) no fim da faixa da safra.
// A safrinha (e o que estiver abaixo) desce; as referências das fórmulas/resumos se ajustam sozinhas.
function addOpBlock(s, tag){
  var n = s.getMaxRows(), vals = s.getRange(1, 1, n, 9).getValues(), m = talColMap(vals[8]);
  var split = findSafraSplit(vals, n, m);
  var r0 = (tag === 'S') ? (split > 0 ? split + 1 : 238) : 10;
  var r1 = (tag === 'S') ? n : (split > 0 ? split - 1 : Math.min(224, n));
  var heads = [];
  for (var L = r0; L <= r1; L++){ var row = vals[L - 1]; if (row && S(row[m.op]).toUpperCase().indexOf('OPERA') === 0) heads.push(L); }
  var BLK = (heads.length >= 2) ? (heads[1] - heads[0]) : 17;
  var lastEnd = heads.length ? heads[heads.length - 1] + BLK - 1 : r0 - 1;
  if (tag === 'S' && lastEnd >= n) s.insertRowsAfter(n, BLK); else s.insertRowsAfter(lastEnd, BLK);
  var r = lastEnd + 1, first = r + 1, last = r + BLK - 1, k = heads.length;
  if (heads.length) s.getRange(heads[heads.length - 1], 1, BLK, TAL_COLS).copyFormatToRange(s, 1, TAL_COLS, r, last);  // mesma formatação do bloco anterior
  var rows = []; for (var i = 0; i < BLK; i++) rows.push(blank(TAL_COLS));
  rows[0][0] = 'OPERAÇÃO ' + (k + 1);
  rows[0][7] = '=SUM($H' + first + ':$H' + last + ')';  rows[0][8] = '=SUM($I' + first + ':$I' + last + ')';
  for (var L2 = first; L2 <= last; L2++){ var i2 = L2 - r, dose = numCell('$E' + L2), area = numCell('$B$2');
    rows[i2][6] = '=IF($D' + L2 + '="","",IFERROR(VLOOKUP($D' + L2 + ',PORTIFÓLIO!$C:$S,17,0),0))';
    rows[i2][7] = '=IF($D' + L2 + '="","",' + dose + '*$G' + L2 + ')';
    rows[i2][8] = '=IF($D' + L2 + '="","",$H' + L2 + '*' + area + ')'; }
  s.getRange(r, 1, BLK, TAL_COLS).clearDataValidations();
  s.getRange(r, 1, BLK, TAL_COLS).setValues(rows);
}
// linha "Data de plantio:" do resumo da safrinha (procura antes do 2º cabeçalho; padrão 234)
function plantioSafRow(vals, n, split){
  // procura o rótulo "Data de plantio:" no resumo da safrinha (antes do 2º cabeçalho; sem ele, na faixa padrão 225..240)
  var r0 = (split > 0) ? Math.max(5, split - 8) : 225, r1 = (split > 0) ? split - 1 : Math.min(240, n);
  for (var L = r0; L <= r1; L++){ var rr = vals[L - 1];
    if (rr && S(rr[0]).toUpperCase().indexOf('PLANTIO') >= 0) return L; }
  return (split > 0) ? split - 3 : 234;                                   // linha padrão do modelo (resumo em split-6 .. split-1)
}
// onde fica o DAE da operação: na coluna "DAP (dias)" quando a aba tem; senão, na linha-cabeçalho da
// operação, ao lado do nome (coluna da CLASSE, que nessa linha é vazia), como "25 DAE" (N() lê o número)
function daeCol(m){ return (m.dap >= 0) ? m.dap : m.classe; }
function daeVal(m, n){ n = N(n); if (m.dap >= 0) return n || ''; return n ? (n + ' DAE') : ''; }
function talColMap(headerRow){
  var m = { op:0, dap:-1, classe:1, produto:2, un:5, dose:8 };   // padrão = layout original
  if (headerRow && headerRow.length){
    for (var c = 0; c < headerRow.length; c++){
      var h = S(headerRow[c]).toUpperCase();
      if (h === 'CLASSE') m.classe = c;
      else if (h === 'PRODUTO') m.produto = c;
      else if (h === 'UN' || h === 'UNIDADE') m.un = c;
      else if (h.indexOf('DOSE') === 0) m.dose = c;           // "DOSE" ou "DOSE/HA"
      else if (h === 'DAP (DIAS)' || h === 'DAP') m.dap = c;  // dias após plantio (op)
    }
  }
  return m;
}
// acha o INÍCIO da safrinha = 2º cabeçalho da tabela (linha com "PRODUTO" na coluna de produto),
// depois do cabeçalho da 1ª safra (linha 9). Retorna a linha (1-based) ou -1 se não houver safrinha.
function findSafraSplit(big, n, m){
  for (var L = 11; L <= n; L++){ var row = big[L - 1]; if (!row) continue;
    if (S(row[m.produto]).toUpperCase() === 'PRODUTO') return L;
  }
  return -1;
}
// operações (com itens) de uma faixa de linhas — lê de um array já carregado (big[L-1])
function readOpsArr(big, r0, r1, m){
  m = m || { op:0, dap:-1, classe:1, produto:2, un:5, dose:8 };
  var ops = [], cur = null;
  for (var L = r0; L <= r1; L++){
    var row = big[L - 1]; if (!row) continue;
    var a = S(row[m.op]), prod = S(row[m.produto]);
    if (a.toUpperCase().indexOf('OPERA') === 0){
      cur = { nome:a, itens:[] };
      var d = N(row[daeCol(m)]); if (d) cur.dap = d;                      // DAE: coluna DAP ou "25 DAE" ao lado do nome (negativo = pré-plantio)
      ops.push(cur);
    }
    if (prod && cur) cur.itens.push({ classe:S(row[m.classe]), produto:prod, dose:N(row[m.dose]), un:S(row[m.un]) });
  }
  return ops;   // TODAS as operações (por posição) — inclusive as vazias; o app revela/preenche os slots livres
}

/* ----------------------------- ESCRITA (EM LOTE) -----------------------------
   Agrupa as edições por aba e faz 1 leitura + escrita em bloco por aba, em vez
   de reler a aba e gravar célula por célula a cada edição. Bem mais rápido.
   Não toca em colunas de fórmula (D na aba do talhão; B2/B3; preço na PORTIFÓLIO). */
function applyEditsBatch(edits, out){
  var byTalhao = {}, port = [], area = [], novos = [], remove = [];
  edits.forEach(function(ed, i){
    ed.__i = i;   // v498: posição no pedido — vai em out.erros[{i,msg}] para o app mostrar a resposta ao lado da edição
    var t = ed.type;
    if (t === 'addtalhao') novos.push(ed);
    else if (t === 'deltalhao') remove.push(ed);
    else if ((t === 'estoque' && !ed.talhao) || t === 'preco' || t === 'pedido' || t === 'custoIni' || t === 'addprod') port.push(ed);   // v429: estoque COM talhão é a coluna ESTOQUE da ÁREA PLANTIO (regra de baixo)
    else if (t === 'area' || t === 'produtividade' || t === 'empreendimento' || t === 'emp_safrinha' || t === 'prod_safrinha' || t === 'estoque') area.push(ed);   // v360: estoque de baixa
    else if (ed.talhao) { (byTalhao[ed.talhao] = byTalhao[ed.talhao] || []).push(ed); }
    else { out.fail++; if (out.msgs.length < 10) out.msgs.push('tipo/sem talhão: ' + t); }
  });
  novos.forEach(function(ed){ applyAddTalhao(ed, out); });   // cria talhões antes das demais edições
  if (port.length) applyPortifolio(port, out);
  if (area.length) applyAreaPlantio(area, out);
  for (var tid in byTalhao) applyTalhao(tid, byTalhao[tid], out);
  remove.forEach(function(ed){ applyDelTalhao(ed, out); });  // exclusões por último
}

// exclui um talhão: remove a linha na ÁREA PLANTIO e a aba do talhão
function applyDelTalhao(ed, out){
  try {
    var id = S(ed.talhao); if (!id) throw 'deltalhao sem id';
    var A = sh('ÁREA PLANTIO');
    if (A){ var last = A.getLastRow();
      if (last >= 2){ var idv = A.getRange(2, 1, last - 1, 1).getValues();
        for (var i = idv.length - 1; i >= 0; i--){ if (S(idv[i][0]) === id) A.deleteRow(2 + i); } } }
    // a aba NÃO é apagada: vira "TL01 (excluído 30/09 14:50)" — dá para recuperar (renomear de volta)
    var s = ss().getSheetByName(id); if (s) s.setName(id + ' (excluído ' + Utilities.formatDate(new Date(), tz_(), 'dd/MM HH:mm') + ')');
    out.ok++;
  } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push(String(err)); }
}

// cria (ou atualiza) um talhão criado no app: linha na ÁREA PLANTIO + aba do talhão com o plano
function applyAddTalhao(ed, out){
  try {
    var id = S(ed.talhao); if (!id) throw 'addtalhao sem id';
    var A = sh('ÁREA PLANTIO'); if (!A) throw 'aba ÁREA PLANTIO não encontrada';
    var last = A.getLastRow(), L = 0;
    if (last >= 2){ var idv = A.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < idv.length; i++){ if (S(idv[i][0]) === id){ L = 2 + i; break; } } }
    if (!L) L = Math.max(last, 1) + 1;
    A.getRange(L, 1, 1, 9).clearDataValidations();
    A.getRange(L, 1, 1, 9).setValues([[id, S(ed.nome), S(ed.empreendimento), N(ed.produtividade), N(ed.area), '', '', S(ed.emp_safrinha), N(ed.prod_safrinha)]]);
    A.getRange(1, 10).setValue('CUSTO R$/ha'); A.getRange(1, 11).setValue('CUSTO TOTAL R$');
    A.getRange(L, 10).setFormula(custoHaFormula(L)); A.getRange(L, 11).setFormula(custoTotalFormula(L));
    fmt_(A.getRange(L, 10, 1, 2), 'R$ #,##0.00');
    if (_localNorm_(ed.estoque)) A.getRange(L, areaPlantioColEstoque_(A, true)).setValue(_localNorm_(ed.estoque));   // v360
    var s = ss().getSheetByName(id) || ss().insertSheet(id);
    var t = { id:id, nome:S(ed.nome), area:N(ed.area), empreendimento:S(ed.empreendimento), produtividade:N(ed.produtividade),
      emp_safrinha:S(ed.emp_safrinha), prod_safrinha:N(ed.prod_safrinha), plantio:'', plantio_safrinha:'' };
    escreveAbaTalhao(s, t, ed.plano || { principal:[], safrinha:[] });
    out.ok++;
  } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push(String(err)); }
}

// PORTIFÓLIO: estoque (T=20) e EM PEDIDO em bloco; preço (S=19) individual (é fórmula/import)
function applyPortifolio(edits, out){
  var P = sh('PORTIFÓLIO');
  if (!P){ edits.forEach(function(){ out.fail++; }); if (out.msgs.length < 10) out.msgs.push('aba PORTIFÓLIO não encontrada'); return; }
  var pcol = pedidoColOf(P), r0 = 4, r1 = 433, nn = r1 - r0 + 1;
  var cvals = P.getRange(r0, 3, nn, 1).getValues();     // C = produto (mapa)
  var map = {}, emptyRows = [];
  for (var i = 0; i < nn; i++){ var pr = S(cvals[i][0]); if (pr){ if (!(pr in map)) map[pr] = r0 + i; } else emptyRows.push(r0 + i); }
  var ei = 0;
  var est = P.getRange(r0, 20, nn, 1).getValues(), estDirty = false;
  var ped = P.getRange(r0, pcol, nn, 1).getValues(), pedDirty = false;
  var ccol = custoIniColOf(P), cini = P.getRange(r0, ccol, nn, 1).getValues(), ciniDirty = false;   // v272
  edits.forEach(function(ed){
    try {
      if (ed.type === 'addprod'){                              // novo produto do portfólio -> 1ª linha vazia
        if (map[S(ed.produto)]){ out.ok++; return; }           // já existe: não duplica
        var La = emptyRows[ei++]; if (!La) throw 'PORTIFÓLIO sem linha vazia p/ ' + ed.produto;
        P.getRange(La, 1, 1, 3).clearDataValidations();
        P.getRange(La, 1, 1, 3).setValues([[S(ed.empresa), S(ed.classe), S(ed.produto)]]);
        if (ed.value !== '' && ed.value != null) P.getRange(La, 19).setValue(ed.value);
        else if (!S(P.getRange(La, 19).getFormula())) P.getRange(La, 19).setFormula(precoFormula(La));   // S VALOR: preço automático
        var vw = P.getRange(La, 22, 1, 2).getFormulas()[0];                                                    // V CONSUMO e W SALDO como no modelo
        if (!S(vw[0]) && !S(vw[1])) P.getRange(La, 22, 1, 2).setFormulas([[consumoFormula(La), '=$T' + La + '-$V' + La]]);
        map[S(ed.produto)] = La; out.ok++; return;
      }
      var L = map[S(ed.produto)]; if (!L) throw 'produto não encontrado: ' + ed.produto;
      var idx = L - r0;
      if (ed.type === 'estoque'){ est[idx][0] = ed.value; estDirty = true; }
      else if (ed.type === 'pedido'){ ped[idx][0] = ed.value; pedDirty = true; }
      else if (ed.type === 'custoIni'){ cini[idx][0] = N(ed.value) > 0 ? N(ed.value) : ''; ciniDirty = true; }
      else if (ed.type === 'preco'){ P.getRange(L, 19).setValue(ed.value); }
      out.ok++;
    } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push(String(err)); }
  });
  if (estDirty) P.getRange(r0, 20, nn, 1).setValues(est);
  if (pedDirty) P.getRange(r0, pcol, nn, 1).setValues(ped);
  if (ciniDirty) P.getRange(r0, ccol, nn, 1).setValues(cini);
}

// ÁREA PLANTIO: poucas edições (por talhão) — grava individual, mas lê o índice de IDs 1 vez
function applyAreaPlantio(edits, out){
  var A = sh('ÁREA PLANTIO');
  if (!A){ edits.forEach(function(){ out.fail++; }); if (out.msgs.length < 10) out.msgs.push('aba ÁREA PLANTIO não encontrada'); return; }
  var last = A.getLastRow(), idv = A.getRange(2, 1, Math.max(1, last - 1), 1).getValues(), map = {};
  for (var i = 0; i < idv.length; i++){ var id = S(idv[i][0]); if (id && !(id in map)) map[id] = 2 + i; }
  edits.forEach(function(ed){
    try {
      var L = map[S(ed.talhao)]; if (!L) throw 'talhão não encontrado: ' + ed.talhao;
      if (ed.type === 'area') A.getRange(L, 5).setValue(N(ed.value));
      else if (ed.type === 'produtividade') A.getRange(L, 4).setValue(N(ed.value));
      else if (ed.type === 'empreendimento') A.getRange(L, 3).setValue(S(ed.value));
      else if (ed.type === 'emp_safrinha') A.getRange(L, 8).setValue(S(ed.value));
      else if (ed.type === 'prod_safrinha') A.getRange(L, 9).setValue(N(ed.value));
      else if (ed.type === 'estoque') A.getRange(L, areaPlantioColEstoque_(A, true)).setValue(_localNorm_(ed.value));   // v360: estoque de baixa (FA/FE; vazio = automático)
      out.ok++;
    } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push(String(err)); }
  });
}

// aba do talhão: 1 leitura do bloco (1..9), aplica tudo em memória, grava B:C e I de volta
function applyTalhao(tid, edits, out){
  var s = sh(tid);
  if (!s){ edits.forEach(function(){ out.fail++; }); if (out.msgs.length < 10) out.msgs.push('aba não encontrada: ' + tid + ' (a planilha não tem uma aba com esse nome)'); return; }
  // 1) operações NOVAS além das existentes: insere os blocos (linhas) primeiro e relê a aba
  edits.forEach(function(ed){ if (ed.type !== 'addopblock') return;
    try { var cnt = Math.max(1, Math.min(50, N(ed.count) || 1)); for (var c = 0; c < cnt; c++) addOpBlock(s, ed.tag); out.ok++; }
    catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push('addopblock: ' + err); } });
  var n = s.getMaxRows();                          // sem teto de 451: a aba cresce com as operações
  var vals = s.getRange(1, 1, n, 9).getValues();   // 0-based: linha L -> vals[L-1]
  var m = talColMap(vals[8]);                      // colunas detectadas pelo cabeçalho
  var split = findSafraSplit(vals, n, m);          // fronteira 1ª safra / safrinha
  var pR1 = (split > 0) ? split - 1 : Math.min(224, n);
  var sR0 = (split > 0) ? split + 1 : 238;
  var dirty = false, reorders = [];
  edits.forEach(function(ed){
    try {
      if (ed.type === 'addopblock') return;                            // já feito acima
      if (ed.type === 'reorderops'){ reorders.push(ed); return; }   // espelho: reescreve a faixa inteira (depois)
      if (ed.type === 'plantio' || ed.type === 'plantio_safrinha'){   // data de plantio PREVISTA (resumo da aba: B4 / safrinha)
        var prow = (ed.type === 'plantio') ? 4 : plantioSafRow(vals, n, split);
        var dv = parseISODate(ed.value);
        // garante o rótulo na coluna A (é por ele que a leitura acha a linha) sem apagar outro texto existente
        var lblA = S((vals[prow - 1] || [])[0]);
        if (!lblA || lblA.toUpperCase().indexOf('PLANTIO') >= 0){ s.getRange(prow, 1).setValue('Data de plantio:'); if (vals[prow - 1]) vals[prow - 1][0] = 'Data de plantio:'; }
        if (dv){ s.getRange(prow, 2).setValue(dv); fmt_(s.getRange(prow, 2), 'dd/mm/yyyy'); }
        else s.getRange(prow, 2).setValue('');
        out.ok++; return;
      }
      if (ed.type === 'ciclo' || ed.type === 'ciclo_safrinha'){       // ciclo (dias) + colheita estimada (fórmula) no resumo
        var base = (ed.type === 'ciclo') ? 1 : (split > 0 ? split - 6 : 231);
        var rowP = base + 3;                                            // "Data de plantio:"
        var rowC = resumoLabelRow(vals, base, 'CICLO') || (base + 4);
        var rowH = resumoLabelRow(vals, base, 'COLHEITA') || (base + 5);
        s.getRange(rowC, 1).setValue('Ciclo (dias):'); s.getRange(rowC, 2).setValue(N(ed.value) || '');
        s.getRange(rowH, 1).setValue('Colheita estimada:');
        s.getRange(rowH, 2).setFormula('=IF(OR($B' + rowP + '="",$B' + rowC + '=""),"",$B' + rowP + '+$B' + rowC + ')');
        fmt_(s.getRange(rowH, 2), 'dd/mm/yyyy');
        out.ok++; return;
      }
      var faixa = ed.tag === 'S' ? [sR0, n] : [10, pR1];
      var op = opByIndex(vals, faixa[0], faixa[1], ed.op, m);
      if (ed.type === 'dose'){
        if (!op) throw 'operação não encontrada (dose)';
        var prodRows = op.body.filter(function(L){ return S(vals[L - 1][m.produto]); });
        var Ld = prodRows[ed.item]; if (!Ld) throw 'insumo não localizado (dose, item ' + (ed.item + 1) + ' de "' + S(vals[op.head - 1][m.op]) + '" — na aba essa operação tem ' + prodRows.length + ' insumo(s): ' + prodRows.map(function(L){ return S(vals[L - 1][m.produto]); }).join(', ') + ')';   // v498: diz o que a aba tem
        vals[Ld - 1][m.dose] = ed.value; dirty = true; out.ok++;
      } else if (ed.type === 'itemprod'){
        if (!op) throw 'operação não encontrada (troca)';
        var Lp = findInOp(vals, op, ed.from, m); if (!Lp) throw 'insumo não localizado (troca): ' + ed.from + ' — em "' + S(vals[op.head - 1][m.op]) + '" a aba tem: ' + op.body.map(function(L){ return S(vals[L - 1][m.produto]); }).filter(String).join(', ');   // v498
        vals[Lp - 1][m.produto] = S(ed.to);
        if (ed.classe) vals[Lp - 1][m.classe] = S(ed.classe);
        dirty = true; out.ok++;
      } else if (ed.type === 'additem'){
        if (!op) throw 'operação não encontrada (add)';
        var La = findInOp(vals, op, ed.produto, m) || firstEmptyInOp(vals, op, m);
        if (!La) throw 'sem linha vazia na operação';
        vals[La - 1][m.produto] = S(ed.produto);
        vals[La - 1][m.dose] = N(ed.dose);
        if (ed.classe) vals[La - 1][m.classe] = S(ed.classe);
        dirty = true; out.ok++;
      } else if (ed.type === 'delitem'){
        if (op){ var Lx = findInOp(vals, op, ed.produto, m);
          if (Lx){ vals[Lx - 1][m.classe] = ''; vals[Lx - 1][m.produto] = ''; vals[Lx - 1][m.dose] = ''; dirty = true; } }
        out.ok++;                                                           // idempotente
      } else if (ed.type === 'dae'){                                         // DAE (dias após emergência) na coluna DAP (B)
        if (!op) throw 'operação não encontrada (dae)';
        var dc = daeCol(m), dvv = daeVal(m, ed.value);                        // com ou sem coluna DAP
        vals[op.head - 1][dc] = dvv; s.getRange(op.head, dc + 1).setValue(dvv);   // linha-cabeçalho da operação
        out.ok++;
      } else { throw 'tipo desconhecido p/ talhão: ' + ed.type; }
    } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push(String(err)); _erroEd_(out, ed, err); }
  });
  if (dirty){
    // grava só nas FAIXAS DE OPERAÇÃO (pula o resumo da safrinha, que tem fórmulas)
    escreveColsTalhao(s, vals, 10, pR1, m);
    escreveColsTalhao(s, vals, sR0, n, m);
  }
  // ESPELHO: reescreve a faixa inteira da safra na ordem/nome do app (depois das edições granulares)
  reorders.forEach(function(ed){
    try { var faixa = ed.tag === 'S' ? [sR0, n] : [10, pR1];
      writeReorderOps(s, vals, m, faixa, ed.ops || []); out.ok++;
    } catch(err){ out.fail++; if (out.msgs.length < 10) out.msgs.push('reorder: ' + err); }
  });
}
// reescreve as operações de UMA safra (faixa [r0,r1]) na ordem recebida: nome (marcador "OPERAÇÃO n" +
// rótulo), DAP e insumos. Grava só as colunas detectadas (op/dap/classe/produto/dose/un); as colunas de
// fórmula (preço/custo) ficam intactas. Renumera os slots físicos = ordem exibida no app (planilha = espelho).
function writeReorderOps(s, vals, m, faixa, ops){
  var r0 = faixa[0], r1 = faixa[1];
  // detecta os blocos (cabeçalho "OPERA" + linhas de corpo) na faixa
  var blocks = [], cur = null;
  for (var L = r0; L <= r1; L++){ var row = vals[L - 1]; if (!row) continue;
    var a = S(row[m.op]);
    if (a.toUpperCase().indexOf('OPERA') === 0){ cur = { head:L, body:[] }; blocks.push(cur); }
    else if (cur){ cur.body.push(L); } }
  if (!blocks.length) throw 'sem operações na aba';
  for (var p = 0; p < blocks.length; p++){
    var blk = blocks[p], op = ops[p] || null;
    var label = (op && op.label) ? (' · ' + S(op.label)) : '';
    vals[blk.head - 1][m.op] = 'OPERAÇÃO ' + (p + 1) + label;                 // cabeçalho: marcador + rótulo
    if (m.dap >= 0) vals[blk.head - 1][m.classe] = '';                         // (sem coluna DAP, a classe do cabeçalho guarda o DAE)
    vals[blk.head - 1][daeCol(m)] = (op && op.dap !== '' && op.dap != null) ? daeVal(m, op.dap) : '';
    vals[blk.head - 1][m.produto] = '';                                        // cabeçalho não tem insumo
    vals[blk.head - 1][m.dose] = '';   vals[blk.head - 1][m.un] = '';
    var itens = (op && op.itens) || [];
    for (var j = 0; j < blk.body.length; j++){ var L2 = blk.body[j], it = itens[j];
      vals[L2 - 1][m.op] = ''; if (m.dap >= 0) vals[L2 - 1][m.dap] = '';
      if (it){ vals[L2 - 1][m.classe] = S(it.classe); vals[L2 - 1][m.produto] = S(it.produto);
               vals[L2 - 1][m.dose] = N(it.dose);     vals[L2 - 1][m.un] = S(it.un); }
      else   { vals[L2 - 1][m.classe] = ''; vals[L2 - 1][m.produto] = ''; vals[L2 - 1][m.dose] = ''; vals[L2 - 1][m.un] = ''; }
    }
  }
  // grava SÓ as colunas gerenciadas (deixa preço/custo = fórmulas intactas)
  var cols = [m.op, m.classe, m.produto, m.dose, m.un]; if (m.dap >= 0) cols.push(m.dap);
  var wn = r1 - r0 + 1;
  cols.forEach(function(c){ var colv = [];
    for (var L = r0; L <= r1; L++) colv.push([vals[L - 1][c]]);
    s.getRange(r0, c + 1, wn, 1).clearDataValidations();
    s.getRange(r0, c + 1, wn, 1).setValues(colv);
  });
}
// grava Classe/Produto (contíguas: produto = classe+1) e Dose de uma faixa — não toca em outras colunas/fórmulas
function escreveColsTalhao(s, vals, r0, r1, m){
  if (r1 < r0) return;
  var wn = r1 - r0 + 1, cCla = m.classe + 1, cDose = m.dose + 1, cp = [], dz = [];
  for (var L = r0; L <= r1; L++){ cp.push([vals[L - 1][m.classe], vals[L - 1][m.produto]]); dz.push([vals[L - 1][m.dose]]); }
  s.getRange(r0, cCla, wn, 2).clearDataValidations();
  s.getRange(r0, cCla, wn, 2).setValues(cp);
  s.getRange(r0, cDose, wn, 1).setValues(dz);
}

// operação opIdx (por POSIÇÃO — inclui as vazias, igual ao app) dentro da faixa, no array em memória
function opByIndex(vals, r0, r1, opIdx, m){
  m = m || { op:0, produto:2 };
  var blocks = [], cur = null;
  for (var L = r0; L <= r1; L++){ var row = vals[L - 1]; if (!row) continue;
    var a = S(row[m.op]);
    if (a.toUpperCase().indexOf('OPERA') === 0){ cur = { head: L, body: [], has: false }; blocks.push(cur);
      // v499 (q): insumo na PRÓPRIA linha "OPERAÇÃO n" (alguém apagou uma linha na aba e o 1º produto subiu). A leitura
      // (readOpsArr) conta esse insumo; a gravação tem que contar igual, senão a dose cai na linha errada e a troca "não localiza"
      if (S(row[m.produto])){ cur.body.push(L); cur.has = true; } }
    else if (cur){ cur.body.push(L); if (S(row[m.produto])) cur.has = true; }
  }
  return blocks[opIdx] || null;
}
function findInOp(vals, op, produto, m){
  for (var j = 0; j < op.body.length; j++){ var L = op.body[j]; if (S(vals[L - 1][m.produto]) === S(produto)) return L; }
  return 0;
}
function firstEmptyInOp(vals, op, m){
  for (var j = 0; j < op.body.length; j++){ var L = op.body[j]; if (!S(vals[L - 1][m.produto])) return L; }
  return 0;
}

// coluna "EM PEDIDO" na PORTIFÓLIO: acha pelo cabeçalho (linha 3); se não existir, cria em W (23)
function pedidoColOf(P){
  var last = Math.max(23, P.getLastColumn());
  var hdr = P.getRange(3, 1, 1, last).getValues()[0];
  for (var c = 0; c < hdr.length; c++){
    var h = S(hdr[c]).toUpperCase();
    if (h.indexOf('EM PEDIDO') === 0 || h === 'PEDIDO' || h === 'PEDIDOS' || h.indexOf('INSUMOS EM PEDIDO') === 0) return c + 1;
  }
  // sem cabeçalho: cria numa coluna NOVA no fim (antes usava W, que no modelo é o SALDO = fórmula — e era sobrescrito)
  var nc = P.getLastColumn() + 1; P.getRange(3, nc).setValue('EM PEDIDO');
  return nc;
}
// coluna "CUSTO INICIAL" (R$/un do estoque inicial da safra — v272): acha pelo cabeçalho (linha 3); se não existir, cria no fim
function custoIniColOf(P){
  var last = Math.max(23, P.getLastColumn());
  var hdr = P.getRange(3, 1, 1, last).getValues()[0];
  for (var c = 0; c < hdr.length; c++){ var h = S(hdr[c]).toUpperCase(); if (h.indexOf('CUSTO INICIAL') === 0 || h === 'CUSTO INI') return c + 1; }
  var nc = P.getLastColumn() + 1; P.getRange(3, nc).setValue('CUSTO INICIAL');
  return nc;
}

/* ============================ LOGIN / ACESSO ============================
   Aba USUÁRIOS APP (uma linha por pessoa) + aba CONFIG APP (EXIGIR LOGIN = SIM/NÃO).
   - PIN guardado EMBARALHADO (SHA-256 com "sal" do script). Para criar/trocar: digite em "PIN NOVO" —
     no 1º login ele vira embaralhado e some da planilha.
   - Sessão = chave ASSINADA (HMAC) com login + versão + validade (30 dias). Trocar PIN / desativar
     aumenta a VERSÃO → os aparelhos daquela pessoa saem na hora.
   - O doGet MANDA SÓ OS DADOS dos módulos liberados (e sem R$ para quem não tem Planejamento/Preços/
     Administrativo); o doPost só GRAVA o que os módulos da pessoa permitem. ADMIN = tudo.
   - EXIGIR LOGIN = NÃO (padrão): funciona como antes para quem não entrou; quem entrou já é filtrado. */
var USU_SHEET = 'USUÁRIOS APP', CFGAPP_SHEET = 'CONFIG APP';
var USU_COLS = ['NOME','LOGIN','PERFIL','MÓDULOS','TELAS','PIN NOVO','PIN','ATIVO','VERSÃO','ÚLTIMO ACESSO','PRODUTOR'];   // v348: PRODUTOR = CPF/CNPJ do produtor desta pessoa (vê "Suas notas" e recebe os avisos dele)
var MODULOS_APP = ['planejamento','campo','precos','admin','tarefas','maquinas'];   // v308: 'maquinas' faltava — a marcação do admin sumia e o módulo não abria para operador
// dados (chaves do doGet) que cada módulo precisa, além dos básicos que sempre vão
var DADOS_SEMPRE = ['safra','produtos','talhoes','planos','maquinas','abas_faltando'];
var MOD_DADOS = {
  planejamento:['ativ_app','bens_app','safras_app','config_app','precos_cultura','precos_app','equipe_sst','retornos','recom_app','movimentacao','tarefas_app','realizado_app','result_app','opplan_app','limites_app','experimentos_app','afericoes_app','stand_app','ocorrencias_app','monit_app','produtividade_app','bulas_app','misturas_app','compras_app','nfe_estados','chuva_est','manutencao','vendas','pesagem','conjuntos_app','catalogo_extra','transferencias_app','movimentos_app','contagens_app'],
  campo:['config_app','equipe_sst','retornos','recom_app','movimentacao','tarefas_app','realizado_app','opplan_app','limites_app','experimentos_app','afericoes_app','stand_app','ocorrencias_app','monit_app','produtividade_app','bulas_app','misturas_app','chuva_est','vendas','pesagem','conjuntos_app','checklist_app','catalogo_extra','transferencias_app','movimentos_app','contagens_app'],
  precos:['precos_app','bulas_app','catalogo_extra'],
  admin:['ativ_app','bens_app','safras_app','compras_app','recom_app','depara_nfe','nfe_resumo','nfe_estados','movimentacao','precos_app','financeiro','manutencao','vendas','pesagem','catalogo_extra','transferencias_app','movimentos_app','contagens_app'],
  tarefas:['tarefas_app','equipe_sst','realizado_app','opplan_app','conjuntos_app'],
  maquinas:['config_app','equipe_sst','realizado_app','manutencao','maquinas_app','abast_app','os_app','conjuntos_app','checklist_app'] };   // v295 · v340: checklist_app
// quem pode GRAVAR cada tipo (payload __x) — módulos
var GRAVA_MOD = { __precos:['precos'], __flatPrecos:['precos'], __entradas:['admin'], __entrada:['admin'], __saida:['campo','planejamento'], __titulo:['admin'], __cadFin:['admin'], __baixa:['admin'], __finArquivo:['admin'], __concilia:['admin'], __bancoIa:['admin'], __fechamento:['admin'], __maqCad:['maquinas','planejamento'], __conjunto:['planejamento','maquinas','campo'], __abastecimento:['maquinas','campo'], __osMaq:['maquinas'], __checklist:['maquinas','campo'],
  __tarefas:['tarefas','campo','planejamento'], __realizado:['campo','planejamento','tarefas'], __result:['planejamento'], __opplan:['planejamento','campo'],
  __limites:['campo','planejamento'], __experimentos:['campo','planejamento'], __afericao:['campo','planejamento'], __stand:['campo','planejamento'], __ocorrencia:['campo','planejamento'], __monit:['campo','planejamento'], __campoFoto:['campo','planejamento','maquinas'], __bula:['precos','planejamento','campo'], __bulaArquivo:['precos','planejamento','campo'], __bulaBaixar:['precos','planejamento','campo'], __bulaIa:['precos','planejamento','campo'], __fispqIa:['precos','planejamento','campo'], __vozIa:['maquinas','campo','planejamento'], __vozAudio:['maquinas','campo','planejamento'], __assistenteIa:['planejamento','campo','precos','admin','tarefas','maquinas'], __misturaIa:['campo','planejamento','precos'], __safraFecho:['planejamento','admin'], __bens:['planejamento','admin'], __atividades:['planejamento','admin'], __transferencia:['planejamento','campo','admin'], __movAvulso:['planejamento','campo','admin'], __contagem:['planejamento','admin'], __renomearProduto:['admin'], __mistura:['campo','planejamento'], __produtividade:['campo','planejamento'], __nfeClassifica:['admin'], __nfeUpload:['admin'], __nfeDepara:['admin'], __nfeReabrir:['admin'], __nfeProdutor:['admin'],
  __recebimento:['admin'], __pendencia:['admin'], __nfeFoto:['admin'], __nfeVenda:['admin'], __recomLink:['campo','planejamento'], __recom:['campo','planejamento','admin'], __manutAjuste:['admin','maquinas'] };   // v443: peças das notas também pelo módulo Máquinas   // v401   // Receber nota é só do Administrativo
// edições de campo (lista) — por tipo; o que não está aqui é só do Planejamento
var EDIT_MOD = { estoque:['admin','planejamento'], pedido:['admin','planejamento'], custoIni:['admin','planejamento'], preco:['precos','planejamento'], addprod:['precos','planejamento'],
  plantio:['campo','planejamento'], plantio_safrinha:['campo','planejamento'], dae:['campo','planejamento'], ciclo:['campo','planejamento'], ciclo_safrinha:['campo','planejamento'] };
function _prop_(k){ var pr = PropertiesService.getScriptProperties(), v = pr.getProperty(k); if (!v){ v = Utilities.getUuid() + '-' + Date.now() + '-' + Math.random(); pr.setProperty(k, v); } return v; }
function _b64_(bytes){ return Utilities.base64EncodeWebSafe(bytes); }
function _hashPin_(login, pin){ return _b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, _prop_('LOGIN_SAL') + '|' + login + '|' + pin, Utilities.Charset.UTF_8)); }
function _lista_(v){ return S(v).split(/[,;\s]+/).map(function(x){ return x.trim().toLowerCase(); }).filter(String); }
function _normLogin_(v){ return S(v).toLowerCase().replace(/\s+/g,''); }
function loginCfg_(){
  var c = CacheService.getScriptCache(), k = c.get('lg_cfg'); if (k) return JSON.parse(k);
  var t = sheetCols_(CFGAPP_SHEET, ['CHAVE','VALOR','OBS']), s = t.s, exig = false, tem = false;
  if (s.getLastRow() >= 2) s.getRange(2,1,s.getLastRow()-1,2).getValues().forEach(function(r){ if (_hkey(r[0]) === 'EXIGIRLOGIN'){ tem = true; exig = /^(SIM|S|1|TRUE|X)$/i.test(S(r[1])); } });
  if (!tem){ var r = _novaLinha_(s); s.getRange(r,1,1,3).setValues([['EXIGIR LOGIN','NÃO','SIM = o app pede login e PIN; cada pessoa vê só os módulos/telas liberados (aba USUÁRIOS APP).']]); }
  sheetCols_(USU_SHEET, USU_COLS);
  var cfg = { exigido:exig }; c.put('lg_cfg', JSON.stringify(cfg), 60); return cfg;
}
function _usuObj_(t, r, row){ var g = function(h){ return r[t.col(h)]; };
  var perfil = S(g('PERFIL')).toUpperCase().indexOf('ADM') === 0 ? 'ADMIN' : 'OPERADOR', at = S(g('ATIVO')).toUpperCase();
  return { row:row, nome:S(g('NOME')), login:_normLogin_(g('LOGIN')), perfil:perfil, modulos:_lista_(g('MÓDULOS')).filter(function(m){ return MODULOS_APP.indexOf(m) >= 0; }),
    telas:_lista_(g('TELAS')), pinNovo:S(g('PIN NOVO')), pin:S(g('PIN')), ativo:!(at === 'NÃO' || at === 'NAO' || at === 'N' || at === 'FALSE' || at === '0'),
    versao:N(g('VERSÃO')) || 0, ultimo:_fmtDT(g('ÚLTIMO ACESSO')), produtor:_doc_(g('PRODUTOR')) }; }   // v348
function usuariosLer_(){
  var t = sheetCols_(USU_SHEET, USU_COLS), s = t.s, out = [];
  if (s.getLastRow() >= 2) s.getRange(2,1,s.getLastRow()-1,t.ncol).getValues().forEach(function(r, i){ var u = _usuObj_(t, r, i + 2); if (u.login) out.push(u); });
  return { t:t, lista:out };
}
var _USU_MEMO_ = null;
function usuarioPorLogin_(login){
  if (!_USU_MEMO_){ var c = CacheService.getScriptCache(), k = c.get('lg_usu');
    if (k) _USU_MEMO_ = JSON.parse(k); else { _USU_MEMO_ = {}; usuariosLer_().lista.forEach(function(u){ _USU_MEMO_[u.login] = u; }); try { c.put('lg_usu', JSON.stringify(_USU_MEMO_), 60); } catch (e) {} } }
  return _USU_MEMO_[_normLogin_(login)] || null;
}
function _usuLimpaCache_(){ _USU_MEMO_ = null; try { CacheService.getScriptCache().removeAll(['lg_usu','lg_cfg','lg_nusu']); } catch (e) {} }
function usuarioInfo_(u){ return { nome:u.nome || u.login, login:u.login, perfil:u.perfil, modulos:u.perfil === 'ADMIN' ? MODULOS_APP.slice() : u.modulos, telas:u.perfil === 'ADMIN' ? [] : u.telas, produtor:u.produtor || '' }; }   // v348: produtor
function tokenGera_(login, ver){ var p = login + '|' + ver + '|' + (Date.now() + 30 * 864e5);
  return _b64_(p) + '.' + _b64_(Utilities.computeHmacSha256Signature(p, _prop_('LOGIN_SEGREDO'))); }
// sessão → {u, admin, mods} · sem sessão → null · sessão ruim → {erro}
function acessoDe_(tk){
  tk = S(tk); if (!tk) return null; var partes = tk.split('.'); if (partes.length !== 2) return { erro:'sessão inválida — entre de novo' };
  var p; try { p = Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString(); } catch (e) { return { erro:'sessão inválida — entre de novo' }; }
  if (_b64_(Utilities.computeHmacSha256Signature(p, _prop_('LOGIN_SEGREDO'))) !== partes[1]) return { erro:'sessão inválida — entre de novo' };
  var f = p.split('|'); if (!(+f[2] > Date.now())) return { erro:'sessão expirada — entre de novo' };
  var u = usuarioPorLogin_(f[0]); if (!u || !u.ativo) return { erro:'usuário desativado' };
  if (u.versao !== +f[1]) return { erro:'o PIN foi trocado — entre de novo' };
  var mods = {}; (u.perfil === 'ADMIN' ? MODULOS_APP : u.modulos).forEach(function(m){ mods[m] = 1; });
  return { u:u, admin:u.perfil === 'ADMIN', mods:mods };
}
function _temMod_(acc, lista){ if (!acc || acc.admin) return true; for (var i = 0; i < lista.length; i++) if (acc.mods[lista[i]]) return true; return false; }
// JSON completo → só o que a pessoa pode ver
function acessoFiltra_(str, acc){
  if (!acc || !acc.u || acc.admin) return str;
  var d = JSON.parse(str), ok = {}; DADOS_SEMPRE.forEach(function(k){ ok[k] = 1; });
  Object.keys(acc.mods).forEach(function(m){ (MOD_DADOS[m] || []).forEach(function(k){ ok[k] = 1; }); });
  Object.keys(d).forEach(function(k){ if (!ok[k]) delete d[k]; });
  if (!_temMod_(acc, ['planejamento','precos','admin'])){   // sem módulo de dinheiro: nada de R$
    (d.produtos || []).forEach(function(p){ p.preco = 0; });
    (d.maquinas || []).forEach(function(m){ m.custo_hm_ha = 0; m.rs_hm = 0; }); }
  return JSON.stringify(d);
}
// null = pode · texto = motivo da recusa
function acessoPodeGravar_(acc, payload){
  if (!acc || acc.admin) return null;
  if (Array.isArray(payload)){ var ruim = payload.filter(function(ed){ return !_temMod_(acc, EDIT_MOD[S(ed && ed.type)] || ['planejamento']); });
    return ruim.length ? 'sem permissão para ' + ruim.length + ' edição(ões) (' + ruim.map(function(e){ return e.type; }).filter(function(x, i, a){ return a.indexOf(x) === i; }).join(', ') + ')' : null; }
  var k = Object.keys(payload || {}).filter(function(x){ return x.indexOf('__') === 0; })[0];
  if (k === '__usuarios') return 'só administrador';
  var mods = GRAVA_MOD[k]; if (!mods) return null;
  return _temMod_(acc, mods) ? null : 'sem permissão para gravar (' + k.slice(2) + ')';
}
function loginFaz_(l){
  var login = _normLogin_(l && l.login), pin = S(l && l.pin).replace(/\D/g, '');
  if (!login || !pin) return { ok:false, erro:'informe login e PIN' };
  var c = CacheService.getScriptCache(), kf = 'lf_' + login, falhas = +c.get(kf) || 0;
  if (falhas >= 5) return { ok:false, erro:'muitas tentativas erradas — espere 10 minutos' };
  var U = usuariosLer_(), u = U.lista.filter(function(x){ return x.login === login; })[0], t = U.t;
  var falha = function(msg){ c.put(kf, String(falhas + 1), 600); return { ok:false, erro:msg || 'login ou PIN errado' }; };
  if (!u) return falha();
  if (!u.ativo) return falha();   // v308: mesma mensagem (não revela quais logins existem)
  if (u.pinNovo){   // PIN digitado na planilha: vira embaralhado, some da planilha e derruba sessões antigas
    var pn = u.pinNovo.replace(/\D/g, ''); if (!/^\d{4,6}$/.test(pn)) return { ok:false, erro:'o PIN NOVO na planilha precisa ter 4 a 6 números' };
    u.pin = _hashPin_(login, pn); u.versao++; _setCells_(t, u.row, { 'PIN':u.pin, 'PIN NOVO':'', 'VERSÃO':u.versao }); }
  if (!u.pin || _hashPin_(login, pin) !== u.pin) return falha();
  c.remove(kf); _setCells_(t, u.row, { 'ÚLTIMO ACESSO':new Date() }); _usuLimpaCache_();
  return { ok:true, token:tokenGera_(login, u.versao), usuario:usuarioInfo_(u), exigido:loginCfg_().exigido };
}
function trocarPin_(acc, r){
  if (!acc || !acc.u) return { ok:false, erro:'entre primeiro' };
  var novo = S(r && r.novo).replace(/\D/g, ''); if (!/^\d{4,6}$/.test(novo)) return { ok:false, erro:'o PIN precisa ter 4 a 6 números' };
  var U = usuariosLer_(), u = U.lista.filter(function(x){ return x.login === acc.u.login; })[0]; if (!u) return { ok:false, erro:'usuário não encontrado' };
  if (_hashPin_(u.login, S(r.atual).replace(/\D/g, '')) !== u.pin) return { ok:false, erro:'PIN atual errado' };
  u.versao++; _setCells_(U.t, u.row, { 'PIN':_hashPin_(u.login, novo), 'PIN NOVO':'', 'VERSÃO':u.versao }); _usuLimpaCache_();
  return { ok:true, token:tokenGera_(u.login, u.versao) };
}
// lista p/ a tela Usuários (sem PIN)
function usuariosLista_(){ return usuariosLer_().lista.map(function(u){ var i = usuarioInfo_(u); i.modulos = u.modulos; i.telas = u.telas; i.ativo = u.ativo; i.ultimo = u.ultimo; i.temPin = !!(u.pin || u.pinNovo); return i; }); }
// salvar (criar/editar) ou excluir — só ADMIN. Sempre sobra pelo menos 1 administrador ativo.
function usuariosSalva_(acc, r){
  var U = usuariosLer_(), t = U.t, s = t.s, lista = U.lista;
  if (r && r.excluir){ var ex = lista.filter(function(x){ return x.login === _normLogin_(r.excluir); })[0]; if (!ex) return { rows:0, erro:'usuário não encontrado' };
    if (ex.perfil === 'ADMIN' && lista.filter(function(x){ return x.perfil === 'ADMIN' && x.ativo && x.login !== ex.login; }).length === 0) return { rows:0, erro:'não dá para excluir o último administrador' };
    s.deleteRow(ex.row); _usuLimpaCache_(); return { rows:1 }; }
  var d = (r && r.salvar) || {}, login = _normLogin_(d.login); if (!/^[a-z0-9._-]{2,30}$/.test(login)) return { rows:0, erro:'login: 2 a 30 letras/números, sem espaço' };
  var antigo = _normLogin_(d.loginAntigo || login), u = lista.filter(function(x){ return x.login === antigo; })[0];
  if (login !== antigo && lista.some(function(x){ return x.login === login; })) return { rows:0, erro:'já existe o login ' + login };
  if (!u && lista.some(function(x){ return x.login === login; })) return { rows:0, erro:'já existe o login ' + login };
  var perfil = S(d.perfil).toUpperCase() === 'ADMIN' ? 'ADMIN' : 'OPERADOR', ativo = d.ativo !== false;
  var sobra = lista.filter(function(x){ return x.perfil === 'ADMIN' && x.ativo && (!u || x.login !== u.login); }).length + (perfil === 'ADMIN' && ativo ? 1 : 0);
  if (sobra === 0) return { rows:0, erro:'precisa ficar pelo menos 1 administrador ativo' };
  var pin = S(d.pinNovo).replace(/\D/g, ''); if (d.pinNovo && !/^\d{4,6}$/.test(pin)) return { rows:0, erro:'o PIN precisa ter 4 a 6 números' };
  if (!u && !pin) return { rows:0, erro:'usuário novo precisa de PIN' };
  var row = u ? u.row : _novaLinha_(s), ver = u ? u.versao : 0;
  if (pin || (u && (u.ativo && !ativo)) || (u && login !== antigo)) ver++;   // PIN novo / desativado / login trocado → sai dos aparelhos
  var vals = { 'NOME':S(d.nome), 'LOGIN':login, 'PERFIL':perfil, 'MÓDULOS':(d.modulos || []).filter(function(m){ return MODULOS_APP.indexOf(m) >= 0; }).join(', '),
    'TELAS':(d.telas || []).join(', '), 'ATIVO':ativo ? 'SIM' : 'NÃO', 'VERSÃO':ver };
  if (d.produtor !== undefined) vals['PRODUTOR'] = _doc_(d.produtor);   // v348: vazio = vê todas
  if (pin){ vals['PIN'] = _hashPin_(login, pin); vals['PIN NOVO'] = ''; }
  _setCells_(t, row, vals); _usuLimpaCache_();
  var eu = acc && acc.u && u && acc.u.login === u.login && ativo;   // editou a si mesmo: chave nova (não cai do app)
  return { rows:1, token:(eu && ver !== u.versao) ? tokenGera_(login, ver) : undefined };
}

/* ----------------------------- ENDPOINTS ----------------------------- */
function json(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function jsonStr(s){ return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON); }

/* Cache dos dados (CacheService), em DUAS partes (ver readData):
   'pb_' = BASE (pesada: abas de talhão, portfólio, preços, equipe) e 'pa_' = APP (leve).
   - gravação do app que só mexe em compras/tarefas/execução/NF-e… limpa só a parte APP (a BASE segue no cache);
   - edição feita À MÃO na planilha limpa as duas (gatilho simples onEdit, abaixo);
   - de qualquer jeito, cada parte vence em CACHE_TTL s (pega fórmulas/IMPORTRANGE que mudam sozinhas).
   Como o valor pode passar de 100KB, é fatiado. */
var CACHE_TTL = 1800, CACHE_TTL_BASE = 1800, _CACHE_ERRO_ = '';   // v431: APP 30 min (era 5) · BASE (abas de talhão): 30 min — gravações do app e edições à mão limpam só as chaves da aba mexida
function cacheGetK_(pfx){
  var c = CacheService.getScriptCache(), meta = c.get(pfx + 'meta');
  if (!meta) return null;
  var n = parseInt(meta, 10), keys = [];
  for (var i = 0; i < n; i++) keys.push(pfx + i);
  var got = c.getAll(keys), parts = [];
  for (var j = 0; j < n; j++){ var v = got[pfx + j]; if (v == null) return null; parts.push(v); }
  return parts.join('');
}
function cachePutK_(pfx, str, ttl){
  try {
    var c = CacheService.getScriptCache(), size = 30000, n = Math.ceil(str.length / size), obj = {};   // 30 mil letras: < 100 KB mesmo com emojis (4 bytes)
    for (var i = 0; i < n; i++) obj[pfx + i] = str.substr(i * size, size);
    obj[pfx + 'meta'] = String(n); obj[pfx + 'ts'] = String(Date.now()) + '.' + Math.random().toString(36).slice(2, 6);   // carimbo: muda a cada releitura (hash leve)
    c.putAll(obj, ttl || CACHE_TTL);
  } catch (e) { _CACHE_ERRO_ = String(e && e.message || e).slice(0, 120); }   // aparece no Log detalhado do app
}
// "geração" de cada parte: toda limpeza troca o número. Uma leitura que começou ANTES da limpeza (gravação
// no meio) não grava no cache — senão a foto antiga ficava até 30 min e a edição parecia desfeita.
function cacheGen_(k){ try { return CacheService.getScriptCache().get(k) || ''; } catch (e) { return ''; } }
function cacheNovaGen_(keys){ try { var o = {}, g = String(Date.now()) + Math.random(); keys.forEach(function(k){ o[k] = g; }); CacheService.getScriptCache().putAll(o, 21600); } catch (e) {} }
// que chaves do pacote APP cada gravação (payload __x) muda. Fora da lista = todas (seguro). [] = nenhuma (login, fotos, link curto…)
var NFE_KEYS_ = ['nfe_resumo','nfe_estados','movimentacao','compras_app','depara_nfe','financeiro','manutencao','vendas','abast_app'];   // v429: diesel da nota mexe no tanque   // financeiro: classificar/cancelar nota mexe nos títulos
var SEM_TRAVA_ = { __campoFoto:1, __bulaArquivo:1, __bulaBaixar:1, __nfeFoto:1, __finArquivo:1, __bancoIa:1, __bulaIa:1, __fispqIa:1, __misturaIa:1 };   // só Drive/UrlFetch: não precisam da trava de gravação · v351: leitura da bula (rede) · v357: parecer da mistura
var APP_INVALIDA_ = { __login:[], __trocarPin:[], __usuarios:[], __recomLink:[], __campoFoto:[], __bulaArquivo:[], __bulaBaixar:[], __nfeFoto:[], __bulaIa:['catalogo_extra'], __fispqIa:[], __vozIa:[], __vozAudio:[], __assistenteIa:[], __misturaIa:[],
  __retorno:['retornos'], __entradas:['movimentacao','compras_app'], __entrada:['movimentacao','compras_app'], __saida:['movimentacao'],
  __tarefas:['tarefas_app'], __realizado:['realizado_app'], __result:['result_app'], __nfeDepara:['depara_nfe'],
  __nfeClassifica:NFE_KEYS_, __nfeUpload:NFE_KEYS_, __recebimento:NFE_KEYS_, __pendencia:NFE_KEYS_, __nfeReabrir:NFE_KEYS_, __nfeProdutor:NFE_KEYS_, __nfeVenda:NFE_KEYS_, __manutAjuste:['manutencao','depara_nfe'],   // v443
  __afericao:['afericoes_app'], __ocorrencia:['ocorrencias_app'], __monit:['monit_app'], __mistura:['misturas_app'], __bula:['bulas_app'], __produtividade:['produtividade_app'],
  __recom:['recom_app'], __stand:['stand_app'], __limites:['limites_app'], __experimentos:['experimentos_app'], __opplan:['opplan_app'], __conjunto:['conjuntos_app'], __titulo:['financeiro'], __cadFin:['financeiro','pesagem'], __baixa:['financeiro'], __finArquivo:[], __concilia:['financeiro'], __bancoIa:[], __fechamento:['financeiro'], __maqCad:['maquinas_app'], __abastecimento:['abast_app'], __osMaq:['os_app'], __checklist:['checklist_app'], __safraFecho:['safras_app'], __bens:['bens_app'], __atividades:['ativ_app'], __transferencia:['movimentacao','transferencias_app'], __movAvulso:['movimentacao','movimentos_app'], __contagem:['movimentacao','contagens_app'] };   // v361 · v362
function _gaKeys_(keys){ return keys.map(function(k){ return 'ga_' + k; }); }
function cacheClear(){ cacheNovaGen_(['gb_'].concat(_gaKeys_(APP_TODAS_))); try { var c = CacheService.getScriptCache(); c.removeAll(['pb_meta','pb_ts','pa_meta','pd_meta','lg_cfg','lg_usu','lg_nusu'].concat(APP_TODAS_.map(function(k){ return 'pa_' + k + '_meta'; }), APP_TODAS_.map(function(k){ return 'pa_' + k + '_ts'; }))); } catch (e) {} }
function cacheClearAppKeys_(keys){ keys = keys || APP_TODAS_; if (!keys.length) return; cacheNovaGen_(_gaKeys_(keys)); try { CacheService.getScriptCache().removeAll(keys.map(function(k){ return 'pa_' + k + '_meta'; }).concat(keys.map(function(k){ return 'pa_' + k + '_ts'; }))); } catch (e) {} }
// hash LEVE para a checagem "?h=1": MD5 dos carimbos das partes do cache (+ quem está logado), sem montar o pacote nem
// calcular MD5 de 1 MB. Parte sem carimbo (vencida/invalidada) → '' = "frio": o app faz o puxar completo direto.
function cacheStamps_(acc, cfg){
  try { var c = CacheService.getScriptCache(), ks = ['pb_ts'].concat(APP_TODAS_.map(function(k){ return 'pa_' + k + '_ts'; })), got = c.getAll(ks), parts = [];
    for (var i = 0; i < ks.length; i++){ if (got[ks[i]] == null) return ''; parts.push(got[ks[i]]); }
    parts.push(JSON.stringify({ exigido:cfg.exigido, usuario:(acc && acc.u) ? usuarioInfo_(acc.u) : null }));
    return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, parts.join('|'), Utilities.Charset.UTF_8));
  } catch (e) { return ''; } }
// cache gravado por versão antiga (sem carimbo): carimba agora, senão a checagem leve ficaria "fria" para sempre
function cacheCarimbaFaltantes_(){
  try { var c = CacheService.getScriptCache(), ks = ['pb_ts'].concat(APP_TODAS_.map(function(k){ return 'pa_' + k + '_ts'; })), got = c.getAll(ks), obj = {}, n = 0;
    ks.forEach(function(k){ if (got[k] == null){ obj[k] = String(Date.now()) + '.v'; n++; } });
    if (n) c.putAll(obj, CACHE_TTL); } catch (e) {} }
function cacheClearApp_(){ cacheClearAppKeys_(APP_TODAS_); }
// edição À MÃO na planilha -> o próximo puxar traz o dado novo (gatilho simples: não precisa instalar)
// v431: aba editada à mão → só as chaves do cache que dependem dela. Aba fora da lista (talhões, PORTIFÓLIO, ÁREA PLANTIO,
// DRE, CUSTO OPERAÇÃO, USUÁRIOS…) continua limpando base + app inteiros, como antes.
var EDIT_ABA_KEYS_ = (function(){ var m = {}; var add = function(nome, keys){ if (nome) m[String(nome).toUpperCase()] = keys; };
  add(BENS_SHEET, ['bens_app']); add(ATIV_SHEET, ['ativ_app']); add(SAFRA_FECHO_SHEET, ['safras_app']); add(RETORNOS_SHEET, ['retornos']); add(MOV_SHEET, ['movimentacao']);
  add(TAREFAS_SHEET_APP, ['tarefas_app']); add(EQUIPE_SHEET, ['equipe_sst']); add(REALIZADO_SHEET_APP, ['realizado_app']); add('RESULTADO APP', ['result_app']);
  add('PLANO OPS APP', ['opplan_app']); add('LIMITES APP', ['limites_app']); add('EXPERIMENTOS APP', ['experimentos_app']);
  add(AFER_SHEET, ['afericoes_app']); add(STAND_SHEET, ['stand_app']); add(OCOR_SHEET, ['ocorrencias_app']); add(MONIT_SHEET, ['monit_app']);
  add(PROD_SHEET, ['produtividade_app']); add(BULAS_SHEET, ['bulas_app']); add(MIST_SHEET, ['misturas_app']); add(CHECK_SHEET, ['checklist_app']);
  add(CATEXTRA_SHEET, ['catalogo_extra']); add('COMPRAS APP', ['compras_app', 'movimentacao']); add(DEPARA_SHEET, ['depara_nfe']);
  add(NFE_IDX_SHEET, ['nfe_resumo', 'nfe_estados']); add(NFE_ITENS_SHEET, ['nfe_resumo', 'nfe_estados']); add(NFE_PEND_SHEET, ['nfe_resumo', 'nfe_estados']); add(NFE_CONFIG_SHEET, ['nfe_resumo', 'nfe_estados']);
  add(MANUT_SHEET, ['manutencao']); add(VENDAS_SHEET, ['vendas']); add(MAQ_APP_SHEET, ['maquinas_app']); add(ABAST_SHEET, ['abast_app']); add(OS_SHEET, ['os_app']);
  add(TRANSF_SHEET, ['transferencias_app']); add(MOVAV_SHEET, ['movimentos_app']); add(RECOM_APP_SHEET, ['recom_app']); add(CONTAGEM_SHEET, ['contagens_app']); add(CONJ_SHEET, ['conjuntos_app']);
  add(CONFIG_APP_SHEET, ['config_app']); add(PRECOS_SHEET, ['precos_app']);
  [FIN_PROD_SHEET, FIN_IMOV_SHEET, FIN_CONTA_SHEET, FIN_TIT_SHEET, FIN_CP_SHEET, FIN_BAIXA_SHEET, BANCO_SHEET, FECH_SHEET, BANCO_REGRA_SHEET].forEach(function(n){ add(n, ['financeiro']); });
  return m; })();
function onEdit(e){
  try { var nome = (e && e.range && e.range.getSheet) ? S(e.range.getSheet().getName()).toUpperCase() : '', ks = nome ? EDIT_ABA_KEYS_[nome] : null;
    if (ks){ cacheClearAppKeys_(ks); return; } } catch (err) {}
  cacheClear(); }
// JSON atual dos dados (cada parte do cache; senão lê a planilha e cacheia)
// UMA leitura pesada por vez (trava do documento, separada da trava das gravações): se 2 aparelhos
// (ou a checagem + o puxar) pedem juntos com o cache vazio, o 2º espera e usa o que o 1º leu —
// antes os dois liam as 20 abas ao mesmo tempo, um atrasava o outro e o Google cortava (~30 s).
var CODE_GS_VERSAO = '2026.12.02-r';   // carimbo desta versão do Code.gs: vai em toda resposta (doGet leve, pacote e doPost) — o app mostra em Sincronizar e avisa quando a planilha ainda roda código antigo
var _SRV_ = null;   // quanto a planilha levou (vai no fim do puxar, p/ o log do app)
// lê do cache as chaves do pacote APP que estão lá (uma ida só ao CacheService para os "meta"); devolve {chave: json}
function cacheGetApp_(keys){
  var out = {}; try {
    var c = CacheService.getScriptCache(), metas = c.getAll(keys.map(function(k){ return 'pa_' + k + '_meta'; })), pedir = [], ns = {};
    keys.forEach(function(k){ var m = metas['pa_' + k + '_meta']; if (!m) return; var n = parseInt(m, 10); ns[k] = n; for (var i = 0; i < n; i++) pedir.push('pa_' + k + '_' + i); });
    if (!pedir.length) return out;
    var got = c.getAll(pedir);
    keys.forEach(function(k){ if (!ns[k]) return; var parts = []; for (var j = 0; j < ns[k]; j++){ var v = got['pa_' + k + '_' + j]; if (v == null) return; parts.push(v); } out[k] = parts.join(''); });
  } catch (e) {}
  return out;
}
// soCache=true: devolve null se faltar qualquer parte (a checagem leve "?h=1" não lê a planilha)
function currentJson(soCache){
  var t0 = Date.now(), info = { base:false, app:false };
  var b = cacheGetK_('pb_'), partes = cacheGetApp_(APP_TODAS_), faltam = APP_TODAS_.filter(function(k){ return partes[k] == null; });
  if (soCache && (b == null || faltam.length)) return null;
  if (b == null || faltam.length){
    var lk = null; try { lk = LockService.getDocumentLock(); } catch (e) {}
    var tem = false; try { tem = lk ? lk.tryLock(55000) : false; } catch (e) {}
    try {
      if (b == null){ b = cacheGetK_('pb_'); if (b == null){ var gb = cacheGen_('gb_'); b = JSON.stringify(readBase_()); if (cacheGen_('gb_') === gb) cachePutK_('pb_', b, CACHE_TTL_BASE); info.base = true; } }
      if (faltam.length){   // re-checa: outro pedido pode ter preenchido enquanto esperava a trava
        var de = cacheGetApp_(faltam), ainda = []; faltam.forEach(function(k){ if (de[k] != null) partes[k] = de[k]; else ainda.push(k); });
        if (ainda.length){
          var gens = {}; ainda.forEach(function(k){ gens[k] = cacheGen_('ga_' + k); });
          var lidas = readAppKeys_(ainda);
          ainda.forEach(function(k){ var str = JSON.stringify(lidas[k] === undefined ? null : lidas[k]); partes[k] = str; if (cacheGen_('ga_' + k) === gens[k]) cachePutK_('pa_' + k + '_', str, APP_TTL_[k] || CACHE_TTL); });
          info.app = ainda; } }
    } finally { if (tem) try { lk.releaseLock(); } catch (e) {} }
  }
  cacheCarimbaFaltantes_();
  info.ms = Date.now() - t0; info.now = Date.now(); if (_CACHE_ERRO_){ info.cacheErro = _CACHE_ERRO_; _CACHE_ERRO_ = ''; } info.gs = CODE_GS_VERSAO; _SRV_ = info;   // now: hora do servidor (o app alinha o relógio do celular)
  var a = '{' + APP_TODAS_.map(function(k){ return JSON.stringify(k) + ':' + partes[k]; }).join(',') + '}';
  return b.slice(0, -1) + ',' + a.slice(1);   // junta os dois objetos JSON num só
}

// ---- Arquivos do Drive para o app (Mapa → ☁️ Drive = contornos; NF-e → ☁️ Drive = XML): lista e entrega arquivos de UMA pasta.
// contornos: pasta "Contornos" ao lado da planilha (ou CONFIG APP → PASTA CONTORNOS) — KML/KMZ/GeoJSON/ZIP/Shapefile.
// nfe: a pasta NFe da CONFIG NFE (PASTA NFE; com Entrada / XML / Rejeitados) — só .xml. O app lê como se fosse do aparelho.
var DRIVE_TIPOS_ = { contornos:{ ext:/\.(kml|kmz|geojson|json|zip|shp|dbf|prj|cpg)$/i, maxMB:20 }, nfe:{ ext:/\.xml$/i, maxMB:5 },
  fotos:{ ext:/\.(jpe?g|png|webp|heic)$/i, maxMB:8 } };   // v333: fotos do campo (o navegador não consegue baixar do Drive direto — CORS — p/ compartilhar como arquivo)
function contornosPasta_(){
  var id = S(configAppMapa_()['PASTA CONTORNOS']).replace(/[^A-Za-z0-9_-]/g, '');
  if (id){ try { return DriveApp.getFolderById(id); } catch (e) {} }
  var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder();
  return _pasta(base, 'Contornos');
}
function drivePasta_(tipo){
  if (tipo === 'fotos'){ var arq = DriveApp.getFileById(ss().getId()), pais = arq.getParents(), base = pais.hasNext() ? pais.next() : DriveApp.getRootFolder(); return _pasta(base, 'Fotos do Campo'); }   // v333
  if (tipo !== 'nfe') return contornosPasta_();
  var cfg = nfeConfig_(); if (cfg.pasta){ try { return DriveApp.getFolderById(cfg.pasta); } catch (e) {} }
  return _pasta(DriveApp.getRootFolder(), 'NFe');
}
function driveLista_(tipo){
  var t = DRIVE_TIPOS_[tipo] || DRIVE_TIPOS_.contornos, pasta = drivePasta_(tipo), out = [], seen = {}, tz = Session.getScriptTimeZone() || 'America/Sao_Paulo';
  var add = function(f, sub){ var n = f.getName(); if (!t.ext.test(n) || seen[f.getId()]) return; seen[f.getId()] = 1;
    out.push({ id:f.getId(), nome:n, pasta:sub || '', kb:Math.round(f.getSize() / 1024), mod:Utilities.formatDate(f.getLastUpdated(), tz, 'yyyy-MM-dd') }); };
  var it = pasta.getFiles(); while (it.hasNext()) add(it.next(), '');
  var subs = pasta.getFolders(), ns = 0;
  while (subs.hasNext() && ns < 30){ var sf = subs.next(); ns++; var fi = sf.getFiles(), k = 0; while (fi.hasNext() && k < 300){ add(fi.next(), sf.getName()); k++; } }
  if (tipo === 'nfe') out.sort(function(a, b){ return b.mod.localeCompare(a.mod) || a.nome.localeCompare(b.nome); });   // nota mais nova primeiro
  else out.sort(function(a, b){ return (a.pasta + '/' + a.nome).localeCompare(b.pasta + '/' + b.nome); });
  return { ok:true, pasta:{ id:pasta.getId(), nome:pasta.getName(), url:pasta.getUrl() }, arquivos:out.slice(0, 500) };
}
// v326: era "driveArquivo_" — MESMO nome da função que GRAVA arquivo no Drive (linha ~394). No Apps Script a última
// declaração vence: desde a v255 toda foto/PDF do app (foto do campo, bula, foto da nota, comprovante) caía aqui e voltava
// "arquivo não encontrado no Drive" / ok 0. Renomeada para driveArquivoLer_.
function driveArquivoLer_(tipo, id){
  var t = DRIVE_TIPOS_[tipo] || DRIVE_TIPOS_.contornos;
  id = S(id).replace(/[^A-Za-z0-9_-]/g, ''); if (!id) return { ok:false, erro:'arquivo não informado' };
  var pasta = drivePasta_(tipo), f; try { f = DriveApp.getFileById(id); } catch (e) { return { ok:false, erro:'arquivo não encontrado no Drive' }; }
  var dentro = false, ps = f.getParents();   // só arquivos de dentro da pasta (ou de uma subpasta dela)
  while (ps.hasNext() && !dentro){ var pp = ps.next(); if (pp.getId() === pasta.getId()) dentro = true; else { var avos = pp.getParents(); while (avos.hasNext() && !dentro) if (avos.next().getId() === pasta.getId()) dentro = true; } }
  if (!dentro) return { ok:false, erro:'o arquivo não está na pasta ' + pasta.getName() };
  if (!t.ext.test(f.getName())) return { ok:false, erro:'tipo de arquivo não aceito' };
  if (f.getSize() > t.maxMB * 1024 * 1024) return { ok:false, erro:'arquivo grande demais (máx. ' + t.maxMB + ' MB)' };
  return { ok:true, nome:f.getName(), b64:Utilities.base64Encode(f.getBlob().getBytes()) };
}

// ---- Autorizar permissões (rode UMA vez pelo editor quando o app avisar "Você não tem permissão para chamar …") ----
// O Web App roda como a dona; quando o Code.gs ganha um serviço novo (ex.: baixar a bula pelo link = UrlFetchApp), o Google
// só pede a permissão nova quando alguém roda uma função no editor. Esta função toca em cada serviço que o Code.gs usa,
// então o Google pede todas as permissões de uma vez: Planilhas, Drive, Gmail (NF-e), internet (bula/NF-e) e gatilhos.
function autorizarPermissoes(){
  var ok = [];
  ok.push('planilha: ' + ss().getName());
  ok.push('drive: ' + DriveApp.getRootFolder().getName());
  try { UrlFetchApp.fetch('https://www.google.com/generate_204', { muteHttpExceptions:true }); ok.push('internet: ok'); } catch (e) { ok.push('internet: ' + e); }
  try { GmailApp.getUserLabelByName('NFE-OK'); ok.push('gmail: ok'); } catch (e) { ok.push('gmail: ' + e); }
  ok.push('gatilhos: ' + ScriptApp.getProjectTriggers().length);
  // v305: diz POR QUE internet/gmail falharam e dá o link de autorização completo
  var falhou = ok.some(function(l){ return /^(internet|gmail): .*(Exception|permiss)/i.test(l); });
  try { var ai = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
    if (ai.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED)
      ok.push('FALTA AUTORIZAR: abra o link abaixo no navegador, entre com a conta dona da planilha e aceite TODAS as caixinhas. Depois rode esta função de novo.\n' + ai.getAuthorizationUrl());
    else if (falhou)
      ok.push('O Google já concedeu tudo o que o appsscript.json pede — então o appsscript.json NÃO tem as permissões de internet/Gmail. Em ⚙️ Configurações do projeto marque "Mostrar o arquivo de manifesto appsscript.json", cole o arquivo sync/appsscript.json do repositório, salve e rode de novo.');
    else ok.push('autorização: completa');
  } catch (e) { ok.push('autorização: ' + e); }
  Logger.log(ok.join('\n'));
  return 'Permissões — ' + ok.join(' · ');
}

function doGet(e){
  try { return doGet_(e); }
  catch (err){ var m = ''; try { m = (err && (err.message || String(err))) || ''; } catch (x) {}
    return json({ ok:false, erro:'a planilha deu erro: ' + (m || 'sem mensagem') }); }
}
function doGet_(e){
  var prm = (e && e.parameter) || {};
  if (prm.acao === 'recom'){   // página do operador (retorno.html) abrindo pelo link curto — sem login
    var rd = readRecomLink_(prm.id);
    return json(rd ? { ok:true, d:rd } : { ok:false, erro:'recomendação não encontrada — peça para reenviarem' });
  }
  if (prm.acao === 'biofabrica'){   // v364: ponte BioFábrica (saldo dos biológicos) — token próprio, sem login
    if (!bioTokenOk_(prm.token)) return json({ ok:false, error:'token da BioFábrica inválido' });
    return json({ ok:true, biologicos:bioSaldos_(), ts:new Date().toISOString() }); }
  var acc = acessoDe_(prm.s);
  if (prm.acao === 'usuarios'){   // tela Usuários (só administrador)
    if (!(acc && acc.admin)) return json({ ok:false, erro:'só o administrador vê os usuários' });
    return json({ ok:true, usuarios:usuariosLista_() }); }
  // NF-e: ?acao=nfe_lista&status=…&token=…  |  ?acao=nfe&chave=…&token=…  (exigem o token da CONFIG NFE OU login com Administrativo)
  if (e && e.parameter && e.parameter.acao){
    var p = e.parameter;
    if (p.acao === 'drive_lista' || p.acao === 'drive_arquivo'){   // arquivos do Drive (contornos / xml da NF-e)
      var dTipo = p.tipo === 'nfe' ? 'nfe' : p.tipo === 'fotos' ? 'fotos' : 'contornos', dOk;   // v333: fotos do campo (mesma regra dos contornos)
      if (dTipo === 'nfe') dOk = nfeTokenOk_(p.token) || (acc && acc.u && _temMod_(acc, ['admin']));   // mesma regra das ações da NF-e
      else dOk = nfeTokenOk_(p.token) || (acc && acc.u && _temMod_(acc, ['campo', 'admin'])) || (!(acc && acc.erro) && !loginCfg_().exigido);
      if (!dOk) return json({ ok:false, erro:(acc && acc.erro) || (dTipo === 'nfe' ? 'token da NF-e inválido ou NF-e não configurada (Sincronizar → Token da NF-e) — ou entre como administrador' : 'entre com seu login para ler o Drive') });
      return json(p.acao === 'drive_lista' ? driveLista_(dTipo) : driveArquivoLer_(dTipo, p.id));
    }
    var sessOk = acc && acc.u && (acc.admin || acc.mods.admin);
    if (!nfeTokenOk_(p.token) && !sessOk) return json({ ok:false, erro:(acc && acc.erro) || 'token da NF-e inválido ou NF-e não configurada' });
    if (p.acao === 'nfe_lista'){ var nl = nfeLista_(p.status); nl.iaOn = !!iaChave_(); return json(nl); }   // v290: iaOn
    if (p.acao === 'capturar'){ var cr = capturarNfe(25000); return json({ ok:cr !== 'ocupado', erro:(typeof cr === 'string') ? cr : '', captura:nfeCapturaInfo_() }); }
    if (p.acao === 'nfe') return json(nfeUma_(p.chave));
    if (p.acao === 'nfe_ia') return json(nfeIaClassificar_(p.chave, p.forcar === '1'));   // v290: classificar uma nota com IA agora
    if (p.acao === 'contratos') return json({ ok:true, contratos:nfeContratos_() });
    if (p.acao === 'nfe_chave') return json(nfeChave_(p.chave));
    if (p.acao === 'pendencias') return json(nfePendenciasLista_(p.status));
    // v442: pasta de XML sem buracos
    if (p.acao === 'nfe_diag') return json(nfeDiag_(35000));
    if (p.acao === 'nfe_varrer') return json(nfeVarrer_(40000, p.reiniciar === '1'));
    if (p.acao === 'nfe_gatilho'){ try { return json(nfeGatilhoRecriar_()); } catch (e){ return json({ ok:false, erro:'não deu para recriar o gatilho: ' + String(e).slice(0, 160) }); } }
    if (p.acao === 'nfe_reler') return json(nfeRelerArquivo_(p.id));
    if (p.acao === 'nfe_ler') return json(nfeLerArquivo_(p.id));
    return json({ ok:false, erro:'ação desconhecida' });
  }
  var cfg = loginCfg_();
  if (acc && acc.erro) return json({ ok:false, login:true, erro:acc.erro, exigido:cfg.exigido });   // sessão velha/derrubada
  if (cfg.exigido && !(acc && acc.u)) return json({ ok:false, login:true, erro:'entre com seu login e PIN', exigido:true });
  // ?h=1 -> devolve só o "hash" (resposta minúscula) para o app checar se mudou antes de baixar tudo.
  // Se o cache está frio (parte vencida ou invalidada), responde na hora hash vazio: o app faz o puxar completo
  // direto, em vez de ler a planilha duas vezes (uma p/ o hash e outra p/ os dados).
  var leve = !!(e && e.parameter && e.parameter.h);
  if (leve){ var hs = cacheStamps_(acc, cfg); return jsonStr(JSON.stringify(hs ? { hash:hs, gs:CODE_GS_VERSAO } : { hash:'', frio:1, gs:CODE_GS_VERSAO })); }   // sem montar o pacote
  var str = acessoFiltra_(currentJson(false), acc);
  if (!(acc && acc.u) && temUsuarios_()){ try { var dd = JSON.parse(str); PACOTES_SO_SESSAO_.forEach(function(k){ delete dd[k]; }); str = JSON.stringify(dd); } catch (e) {} }   // v311: sem sessão, sem Financeiro
  str = str.slice(0, -1) + ',"acesso":' + JSON.stringify({ exigido:cfg.exigido, usuario:(acc && acc.u) ? usuarioInfo_(acc.u) : null }) + ',"cap":{"lote":1,"cacheAba":1,"sCorpo":1}}';
  if (_SRV_) str = str.slice(0, -1) + ',"_srv":' + JSON.stringify(_SRV_) + '}';   // fora do hash (muda a cada leitura)
  return jsonStr(str);
}

var _ACC_ = null;   // sessão do pedido atual (doPost)
// v311: tipos do Financeiro que exigem sessão quando a planilha tem usuários (dados bancários e CPF não ficam abertos pela URL)
var FIN_SO_SESSAO_ = { __cadFin:1, __titulo:1, __baixa:1, __concilia:1, __fechamento:1, __finArquivo:1, __bancoIa:1 }, PACOTES_SO_SESSAO_ = ['financeiro', 'vendas'];
function temUsuarios_(){ try { var c = CacheService.getScriptCache(), k = c.get('lg_nusu'); if (k != null) return k === '1'; var n = (usuariosLer_().lista || []).length > 0; c.put('lg_nusu', n ? '1' : '0', 600); return n; } catch (e) { return false; } }
function doPost(e){
  var out = { ok:0, fail:0, msgs:[], gs:CODE_GS_VERSAO }, base = false, inval = {};
  // TRAVA: uma gravação por vez. Dois aparelhos (ou 2 envios do mesmo) gravando juntos podiam
  // apagar a linha errada do razão ou perder uma compra na COMPRAS APP. Quem chega depois espera.
  var payload = null; try { payload = JSON.parse(e.postData.contents); } catch (err){ out.fail = 1; out.msgs.push('payload inválido: ' + err); return json(out); }
  // foto/PDF para o Drive e download de bula não mexem na planilha: ficam FORA da trava (uma foto de 1 MB segurava todo mundo)
  var ks1 = (payload && !Array.isArray(payload) && typeof payload === 'object') ? Object.keys(payload).filter(function(k){ return k.indexOf('__') === 0; }) : [];
  var semTrava = ks1.length === 1 && SEM_TRAVA_[ks1[0]];
  var lock = semTrava ? null : LockService.getScriptLock();
  if (lock && !lock.tryLock(20000)){ out.fail = 1; out.msgs.push('planilha ocupada — tente de novo'); return json(out); }
  try {
    var acc = acessoDe_((e && e.parameter && e.parameter.s) || (payload && !Array.isArray(payload) && payload.s)), cfg = loginCfg_();   // v311: token também no corpo do POST
    _ACC_ = acc;
    if (payload && !Array.isArray(payload) && typeof payload.fn === 'string' && !ks1.length){   // v364: BioFábrica ({fn:'getEstoque'|'movimentar', token}) — fora do fluxo do app
      var bf = bioFabricaPost_(payload); if (bf && bf.ok && (payload.fn === 'movimentar' || payload.fn === 'lote')) inval.movimentacao = 1; return json(bf); }
    // v311: com usuários cadastrados, o Financeiro só grava com sessão (mesmo com EXIGIR LOGIN = NÃO)
    var ksFin = Array.isArray(payload && payload.__lote) ? payload.__lote.map(function(p){ return Object.keys(p || {}).filter(function(k){ return k.indexOf('__') === 0; })[0]; }) : ks1;
    if (!(acc && acc.u) && ksFin.some(function(k){ return FIN_SO_SESSAO_[k]; }) && temUsuarios_()){ out.fail = 1; out.msgs.push('entre com seu login para mexer no Financeiro'); return json(out); }
    // __lote: vários payloads (um tipo cada) numa requisição só — grava um a um, na ordem, e responde um resultado por item
    if (payload && Array.isArray(payload.__lote)){
      var lista = payload.__lote; out.itens = [];
      if (lista.length > 40){ out.fail = 1; out.msgs.push('lote grande demais'); }
      else lista.forEach(function(p){ var o = { ok:0, fail:0, msgs:[] }, r = gravaUm_(p, acc, cfg, o);
        if (r.base) base = true; (r.inval || []).forEach(function(k){ inval[k] = 1; });
        out.itens.push(o); out.ok += +o.ok || 0; if (o.fail) out.fail = 1; out.msgs = out.msgs.concat(o.msgs); });
    } else { var r1 = gravaUm_(payload, acc, cfg, out); if (r1.base) base = true; (r1.inval || []).forEach(function(k){ inval[k] = 1; }); }
  } catch(err){ out.fail++; out.msgs.push('erro na planilha: ' + err); }   // v323: idem (falha de verdade, o app reenvia)
  finally {
    // invalida o cache: o próximo puxar traz o dado fresco. Mexeu na BASE = tudo; senão só as chaves da parte APP que a gravação muda.
    if (base) cacheClear(); else cacheClearAppKeys_(Object.keys(inval));
    if (lock) lock.releaseLock();
  }
  return json(out);
}
// grava UM payload (um tipo __x). Devolve { base, inval }: base = mexeu na planilha-base; inval = chaves do pacote APP a invalidar
function gravaUm_(payload, acc, cfg, out){
  var base = false, semCache = false;
  try {
    var chaves = (payload && !Array.isArray(payload) && typeof payload === 'object') ? Object.keys(payload).filter(function(k){ return k.indexOf('__') === 0; }) : [];
    var livre = chaves.length === 1 && (chaves[0] === '__login' || chaves[0] === '__retorno');   // login e retorno do operador (retorno.html) não pedem sessão
    if (chaves.length > 1){ out.fail = 1; out.msgs.push('pedido inválido: um tipo de gravação por vez'); semCache = true; }
    else if (!livre && acc && acc.erro){ out.fail = 1; out.login = true; out.msgs.push(acc.erro); semCache = true; }
    else if (!livre && cfg.exigido && !(acc && acc.u)){ out.fail = 1; out.login = true; out.msgs.push('entre com seu login e PIN'); semCache = true; }
    else if (!livre && acc && acc.u && acessoPodeGravar_(acc, payload)){ out.fail = 1; out.msgs.push(acessoPodeGravar_(acc, payload)); semCache = true; }
    else if (payload && payload.__login){          // login + PIN → sessão
      semCache = true; var lg = loginFaz_(payload.__login); out.ok = lg.ok ? 1 : 0; if (!lg.ok){ out.fail = 1; out.msgs.push(lg.erro); } else { out.token = lg.token; out.usuario = lg.usuario; out.exigido = lg.exigido; }
    } else if (payload && payload.__trocarPin){    // a própria pessoa troca o PIN
      semCache = true; var tp = trocarPin_(acc, payload.__trocarPin); out.ok = tp.ok ? 1 : 0; if (!tp.ok){ out.fail = 1; out.msgs.push(tp.erro); } else out.token = tp.token;
    } else if (payload && payload.__usuarios){     // tela Usuários (só ADMIN): criar/editar/excluir
      if (!(acc && acc.admin)){ out.fail = 1; out.msgs.push('só administrador'); }
      else { var us = usuariosSalva_(acc, payload.__usuarios); out.ok = us.rows; if (us.token) out.token = us.token; if (us.erro){ out.fail = 1; out.msgs.push(us.erro); } }
    } else if (payload && payload.__precos){         // módulo Preços: regrava a aba de histórico inteira
      var pr = writePrecosSheet(payload.__precos); out.ok = pr.rows; base = true;
    } else if (payload && payload.__flatPrecos){   // publica a lista plana produto->preço (p/ o planejamento buscar)
      var fr = writeFlatPrecos(payload.__flatPrecos, payload.safra); out.ok = fr.rows; out.religados = fr.religados || 0; base = true;
    } else if (payload && payload.__recomLink){     // link curto da recomendação (PDF / QR Code)
      var rk = writeRecomLink_(payload.__recomLink); out.ok = rk.rows; semCache = true; if (rk.erro){ out.fail = 1; out.msgs.push(rk.erro); }
    } else if (payload && payload.__retorno){       // baixa do operador (página retorno.html)
      var rr = writeRetorno(payload.__retorno); out.ok = rr.rows; if (rr.erro){ out.fail = 1; out.msgs.push(rr.erro); }
    } else if (payload && payload.__entradas){       // VÁRIAS compras (e exclusões) numa requisição só
      var ens = writeComprasApp(payload.__entradas); out.ok = ens.rows; out.ids = ens.ids;
    } else if (payload && payload.__entrada){        // compra do app -> entrada no razão de estoque
      var en = writeCompraApp(payload.__entrada); out.ok = en.rows; out.ids = en.ids;
    } else if (payload && payload.__saida){          // recomendação aprovada -> saída no razão (sincroniza entre aparelhos)
      var sr = writeSaida(payload.__saida); out.ok = sr.rows;
    } else if (payload && payload.__tarefas){        // módulo Tarefas: equipe + tarefas (regrava as abas)
      var tk = writeTarefasApp(payload.__tarefas); out.ok = tk.rows;
    } else if (payload && payload.__realizado){      // status/execução das operações de campo (merge por chave)
      var rz = writeRealizadoApp(payload.__realizado); out.ok = rz.rows;
    } else if (payload && payload.__result){         // Resultados: colhido/preço por talhão/safra (merge por chave)
      var rzt = writeMapApp('RESULTADO APP', payload.__result); out.ok = rzt.rows;
    } else if (payload && finBloqueado_() && (payload.__titulo || payload.__baixa || payload.__concilia || payload.__fechamento || payload.__finArquivo || payload.__bancoIa)){   // v441
      out.fail = 1; out.msgs.push('Lançamentos do Financeiro bloqueados — libere em Escritório → Cadastros (ou CONFIG APP → FINANCEIRO BLOQUEADO = NÃO)');
    } else if (payload && payload.__titulo){        // financeiro (v273): título a pagar/receber — cria, edita, marca pago, exclui
      var tg = tituloGrava_(payload.__titulo, acc); out.ok = tg.rows; if (tg.erro){ out.fail = 1; out.msgs.push(tg.erro); }
    } else if (payload && payload.__baixa){         // financeiro (v274): baixa na conta do produtor (cria/edita/exclui; recalcula o título)
      var bg = baixaGrava_(payload.__baixa, acc); out.ok = bg.rows; if (bg.erro){ out.fail = 1; out.msgs.push(bg.erro); }
    } else if (payload && payload.__concilia){      // v291: conciliação bancária (baixas + lançamentos avulsos + linhas do extrato + regras)
      var cg2 = conciliaGrava_(payload.__concilia, acc); out.ok = cg2.rows; out.concilia = cg2; if (cg2.erro){ out.fail = 1; out.msgs.push(cg2.erro); }
    } else if (payload && payload.__fechamento){    // v292: fechamento do mês → Drive + e-mail ao contador + aba FECHAMENTOS
      var fe = fechamentoEnviar_(payload.__fechamento, acc); out.ok = fe.rows; out.fechamento = fe; if (fe.erro){ out.fail = 1; out.msgs.push(fe.erro); }
    } else if (payload && payload.__bancoIa){       // v291: categoria sugerida pela IA para linhas do extrato sem regra
      var bi = bancoIa_(payload.__bancoIa); out.ok = 1; out.sug = bi.sug; out.semChave = !!bi.semChave; if (bi.erro) out.msgs.push(bi.erro);
    } else if (payload && payload.__finArquivo){    // comprovante da baixa → Drive
      out.arquivo = finArquivo_(payload.__finArquivo); out.ok = out.arquivo && out.arquivo.url ? 1 : 0;
      if (!out.ok){ out.fail = 1; out.msgs.push('comprovante: ' + ((out.arquivo && out.arquivo.erro) || 'não gravou no Drive')); }   // v326
    } else if (payload && payload.__cadFin){        // cadastros do financeiro (produtores, imóveis, contas) — só ADMIN quando há login
      if (acc && acc.u && !acc.admin){ out.fail = 1; out.msgs.push('só administrador'); }
      else { var cg = cadFinGrava_(payload.__cadFin); out.ok = cg.rows; if (cg.erro){ out.fail = 1; out.msgs.push(cg.erro); } }
    } else if (payload && (payload.__nfeClassifica || payload.__nfeUpload || payload.__recebimento || payload.__pendencia || payload.__nfeFoto || payload.__nfeReabrir || payload.__nfeProdutor || payload.__nfeVenda || payload.__manutAjuste)){   // NF-e: exigem o token · v443: __manutAjuste
      if (!nfeTokenOk_(payload.token) && !(_ACC_ && _ACC_.u)){ out.fail = 1; out.msgs.push('token da NF-e inválido'); }
      else if (payload.__recebimento){ var rb = nfeRecebimento_(payload.__recebimento); out.ok = rb.rows; if (rb.erro){ out.fail = 1; out.msgs.push(rb.erro); } }
      else if (payload.__pendencia && typeof nfePendencia_ === 'function'){ var pd = nfePendencia_(payload.__pendencia); out.ok = pd.rows; if (pd.erro){ out.fail = 1; out.msgs.push(pd.erro); } }
      else if (payload.__nfeFoto && typeof nfeFoto_ === 'function'){ out.foto = nfeFoto_(payload.__nfeFoto); out.ok = out.foto && out.foto.url ? 1 : 0;
        if (!out.ok){ out.fail = 1; out.msgs.push('foto da nota: ' + ((out.foto && out.foto.erro) || 'não gravou no Drive')); } }   // v326
      else if (payload.__nfeProdutor){ var np = nfeAddProdutor_(payload.__nfeProdutor); out.ok = np.rows; if (np.erro){ out.fail = 1; out.msgs.push(np.erro); } }
      else if (payload.__nfeReabrir){ var ra = nfeReabrir_(payload.__nfeReabrir); out.ok = ra.rows; if (ra.erro){ out.fail = 1; out.msgs.push(ra.erro); } else if (ra.status) out.reabrir = { status:ra.status, obs:ra.obs, tipo:ra.tipo }; }   // v319: o app mostra o que a nota virou
      else if (payload.__nfeVenda){ var vd = nfeVenda_(payload.__nfeVenda, acc); out.ok = vd.rows; if (vd.erro){ out.fail = 1; out.msgs.push(vd.erro); } }   // v277
      else if (payload.__nfeClassifica){ var nc = nfeClassifica_(payload.__nfeClassifica); out.ok = nc.rows; if (nc.erro){ out.fail = 1; out.msgs.push(nc.erro); } }
      else if (payload.__manutAjuste){ var ma = manutAjuste_(payload.__manutAjuste); out.ok = ma.rows; if (ma.erro){ out.fail = ma.rows ? 0 : 1; out.msgs.push(ma.erro); } }   // v443: apropriar depois / dividir peça da nota
      else if (payload.__nfeUpload){ out.nfe = processarXmlNfe(S(payload.__nfeUpload.xml), 'app'); out.ok = 1; }   // (a trava do doPost já protege)
    } else if (payload && payload.__nfeDepara){        // NF-e: memória de-para (CNPJ + código do produto -> produto do app)
      var dp = writeDeParaNfe(payload.__nfeDepara.itens); out.ok = dp.rows;
    } else if (payload && payload.__afericao){        // aferições do Campo (pulverizador, colheita, semeadura) — merge por chave
      var af = writeAfericoesApp(payload.__afericao); out.ok = af.rows;
    } else if (payload && payload.__monit){           // v328: monitoramento de pragas/doenças/daninhas (GPS) — merge por chave
      var mo = writeMonitApp(payload.__monit); out.ok = mo.rows;
    } else if (payload && payload.__checklist){       // v340: checklist pré-uso do operador — merge por chave
      var ck = writeChecklistApp(payload.__checklist); out.ok = ck.rows;
    } else if (payload && payload.__ocorrencia){      // anotações e ocorrências do Campo — merge por chave
      var oc = writeOcorrenciasApp(payload.__ocorrencia); out.ok = oc.rows;
    } else if (payload && payload.__campoFoto){       // foto de ocorrência/anotação → Drive (pasta "Fotos do Campo")
      out.foto = campoFoto_(payload.__campoFoto); out.ok = out.foto && out.foto.url ? 1 : 0; semCache = true;
      if (!out.ok){ out.fail = 1; out.msgs.push('foto: ' + ((out.foto && out.foto.erro) || 'não gravou no Drive')); }   // v323: antes respondia "ok 0" sem dizer por quê
    } else if (payload && payload.__mistura){         // misturas de produtos + eficácia (Campo) — merge por chave
      var mi = writeMisturasApp(payload.__mistura); out.ok = mi.rows;
    } else if (payload && payload.__bula){            // bulas dos produtos (módulo Preços) — merge por chave
      var bl = writeBulasApp(payload.__bula); out.ok = bl.rows;
    } else if (payload && payload.__bulaBaixar){      // bula / FISPQ: baixa o PDF de um link da web → Drive (pasta "Bulas")
      out.arquivo = bulaBaixar_(payload.__bulaBaixar); semCache = true;
      if (out.arquivo && out.arquivo.url) out.ok = 1; else { out.fail = 1; out.msgs.push((out.arquivo && out.arquivo.erro) || 'não baixou'); }
    } else if (payload && payload.__bulaIa){          // v351: lê a bula em PDF com a IA → campos da ficha + CATÁLOGO EXTRA
      var bi = bulaIa_(payload.__bulaIa);   // grava CATÁLOGO EXTRA → invalida só catalogo_extra (APP_INVALIDA_)
      if (bi && !bi.erro){ out.ok = 1; out.bula = bi.bula; out.extra = bi.extra; out.resumo = bi.resumo; if (bi.fqRotulo) out.fqRotulo = bi.fqRotulo; if (bi.comp) out.comp = bi.comp; if (bi.aviso) out.msgs.push(bi.aviso); }
      else { out.fail = 1; out.msgs.push('bula: ' + ((bi && bi.erro) || 'não li')); }
    } else if (payload && payload.__fispqIa){         // v463: lê a FISPQ em PDF com a IA → dados para a mistura (o app guarda na ficha da bula)
      var fqi = fispqIa_(payload.__fispqIa);
      if (fqi && !fqi.erro){ out.ok = 1; out.fispq = fqi.fispq; out.resumo = fqi.resumo; }
      else { out.fail = 1; out.msgs.push('FISPQ: ' + ((fqi && fqi.erro) || 'não li')); }
    } else if (payload && payload.__recom){   // v401: recomendações compartilhadas — mapa id → registro (merge por _u; del = apagada)
      var rc1 = writeMapApp(RECOM_APP_SHEET, payload.__recom); out.ok = rc1.rows;
    } else if (payload && payload.__atividades){   // v438: safras, atividades e safra de origem das vendas — mapa id → registro (merge por _u; del = apagado)
      var at1 = writeMapApp(ATIV_SHEET, payload.__atividades); out.ok = at1.rows;
    } else if (payload && payload.__bens){         // v426: bens do patrimônio — mapa id → {id, nome, tipo, valor, data, obs, del, _u}
      var bn1 = writeMapApp(BENS_SHEET, payload.__bens); out.ok = bn1.rows;
    } else if (payload && payload.__safraFecho){   // v418: fechamentos de safra (foto dos números) — mapa id → registro (merge por _u; del = apagado)
      var sf1 = writeMapApp(SAFRA_FECHO_SHEET, payload.__safraFecho); out.ok = sf1.rows;
    } else if (payload && payload.__movAvulso){   // v384: movimento avulso (empréstimo, devolução, venda, compra sem nota) → 1 linha no razão + aba MOVIMENTOS APP
      var mv = writeMovAvulsos_(payload.__movAvulso); out.ok = mv.n;
    } else if (payload && payload.__transferencia){   // v361: transferência de estoque entre fazendas → 2 linhas no razão + aba TRANSFERÊNCIAS APP
      var tf = writeTransferencias_(payload.__transferencia); out.ok = tf.n;
    } else if (payload && payload.__contagem){        // v362: contagem física → ajustes (ENTRADA/SAÍDA) no razão + aba CONTAGENS APP
      var ctg = writeContagens_(payload.__contagem); out.ok = ctg.n;
    } else if (payload && payload.__renomearProduto){   // v366: renomear/mesclar produto em todas as abas (só administrador)
      if (acc && acc.u && !acc.admin){ out.fail = 1; out.msgs.push('só administrador'); }
      else { var rn = renomearProduto_(payload.__renomearProduto); if (rn.erro){ out.fail = 1; out.msgs.push(rn.erro); } else { out.ok = 1; out.renomear = rn; base = true; } }
    } else if (payload && payload.__vozIa){           // v421: lançamento por voz — a IA extrai máquina/horímetro/litros do texto falado (nada gravado)
      var vz = vozIa_(payload.__vozIa);
      if (vz && !vz.erro){ out.ok = 1; out.campos = vz.campos; } else { out.fail = 1; out.msgs.push('voz: ' + ((vz && vz.erro) || 'sem resposta')); }
    } else if (payload && payload.__assistenteIa){    // v425: assistente — pergunta + resumo dos números do app (nada gravado)
      var asx = assistenteIa_(payload.__assistenteIa);
      if (asx && !asx.erro){ out.ok = 1; out.resposta = asx.resposta; } else { out.fail = 1; out.msgs.push('assistente: ' + ((asx && asx.erro) || 'sem resposta')); }
    } else if (payload && payload.__vozAudio){        // v423: áudio do WhatsApp → transcrição (Gemini) + padronização (nada gravado)
      var va = vozAudio_(payload.__vozAudio);
      if (va && !va.erro){ out.ok = 1; out.texto = va.texto; out.campos = va.campos || null; } else { out.fail = 1; out.msgs.push('áudio: ' + ((va && va.erro) || 'sem resposta')); }
    } else if (payload && payload.__misturaIa){       // v357: parecer da IA sobre a compatibilidade da calda (nada gravado na planilha)
      var mx = misturaIa_(payload.__misturaIa);
      if (mx && !mx.erro){ out.ok = 1; out.parecer = mx.parecer; if (mx.aviso) out.msgs.push(mx.aviso); } else { out.fail = 1; out.msgs.push('mistura: ' + ((mx && mx.erro) || 'sem parecer')); }
    } else if (payload && payload.__bulaArquivo){     // bula / FISPQ em PDF → Drive (pasta "Bulas")
      out.arquivo = bulaArquivo_(payload.__bulaArquivo); out.ok = out.arquivo && out.arquivo.url ? 1 : 0; semCache = true;
      if (!out.ok){ out.fail = 1; out.msgs.push('bula: ' + ((out.arquivo && out.arquivo.erro) || 'não gravou no Drive')); }   // v326: motivo no log do app
    } else if (payload && payload.__produtividade){   // estimativas de produtividade do Campo — merge por chave
      var pd = writeProdutividadeApp(payload.__produtividade); out.ok = pd.rows;
    } else if (payload && payload.__stand){           // contagens de stand do Campo — merge por chave
      var stn = writeStandApp(payload.__stand); out.ok = stn.rows;
    } else if (payload && payload.__limites){         // limites (contornos) dos talhões importados no Mapa (merge por chave)
      var lim = writeMapApp('LIMITES APP', payload.__limites); out.ok = lim.rows;
    } else if (payload && payload.__maqCad){         // v295: módulo Máquinas — cadastro/plano de preventivas (merge por chave)
      var mq1 = writeMapApp(MAQ_APP_SHEET, payload.__maqCad); out.ok = mq1.rows;
    } else if (payload && payload.__conjunto){       // v302: conjuntos montados / edições / conjunto por operação (merge por chave)
      var cj1 = writeMapApp(CONJ_SHEET, payload.__conjunto); out.ok = cj1.rows;
    } else if (payload && payload.__abastecimento){  // v295: abastecimentos e entradas no tanque
      var mq2 = writeMapApp(ABAST_SHEET, payload.__abastecimento); out.ok = mq2.rows;
    } else if (payload && payload.__osMaq){          // v295: ordens de serviço
      var mq3 = writeMapApp(OS_SHEET, payload.__osMaq); out.ok = mq3.rows;
    } else if (payload && payload.__experimentos){    // v278: experimentos (áreas de referência dentro do talhão), merge por chave
      var exr = writeMapApp('EXPERIMENTOS APP', payload.__experimentos); out.ok = exr.rows;
    } else if (payload && payload.__opplan){          // ordem + nomes das operações (merge por chave)
      var opl = writeMapApp('PLANO OPS APP', payload.__opplan); out.ok = opl.rows;
    } else if (Array.isArray(payload)) {
      applyEditsBatch(payload, out); base = true;   // edições de campo (dose, estoque, área…): mexem na BASE
    } else {
      var kd = Object.keys(payload || {}).filter(function(k){ return k.indexOf('__') === 0; });
      out.fail = 1; out.msgs.push('tipo desconhecido: ' + (kd.length ? kd.join(', ') : 'payload sem __tipo') + ' — atualize o app ou o Code.gs');   // v429
    }
  } catch(err){ out.fail++; out.msgs.push('erro na planilha: ' + err); }   // v323: conta como falha — antes o app achava que tinha gravado e descartava o pendente
  if (_MAP_ERROS_.length){ out.msgs = out.msgs.concat(_MAP_ERROS_); _MAP_ERROS_ = []; }   // registro grande demais: avisa, o resto foi gravado
  var ch = chaves && chaves.length === 1 ? chaves[0] : '';
  return { base:base, inval: base ? [] : (semCache ? [] : (ch && APP_INVALIDA_[ch]) ? APP_INVALIDA_[ch] : APP_TODAS_) };
}

/* ------------------------- MANUTENÇÃO (rodar à mão) -------------------------
   Remove as REGRAS de validação de dados (listas suspensas / "rejeitar entrada")
   de TODAS as abas. NÃO apaga valores nem fórmulas — só tira as regras que fazem
   a planilha recusar o que o app grava. Rode UMA vez pelo editor do Apps Script:
   selecione "limparValidacoes" no menu de funções e clique em Executar
   (autorize o acesso na 1ª vez). Não precisa reimplantar o Web App. */
function limparValidacoes(){
  var sheets = ss().getSheets(), n = 0, nomes = [];
  sheets.forEach(function(s){
    var rng = s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns());
    rng.clearDataValidations();
    n++; nomes.push(s.getName());
  });
  var msg = 'Validações removidas de ' + n + ' aba(s): ' + nomes.join(', ');
  Logger.log(msg);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Pronto', 8); } catch (e) {}
  return msg;
}

/* Versão só das abas que o app grava (talhões TL*, PORTIFÓLIO e ÁREA PLANTIO),
   caso queira manter as listas das demais abas. */
function limparValidacoesApp(){
  var sheets = ss().getSheets(), n = 0, nomes = [];
  sheets.forEach(function(s){
    var nome = s.getName(), up = nome.toUpperCase();
    if (up.indexOf('TL') === 0 || up === 'PORTIFÓLIO' || up === 'ÁREA PLANTIO') {
      s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).clearDataValidations();
      n++; nomes.push(nome);
    }
  });
  var msg = 'Validações removidas de ' + n + ' aba(s): ' + nomes.join(', ');
  Logger.log(msg);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Pronto', 8); } catch (e) {}
  return msg;
}

/* ------------------------- AUDITORIA (rodar à mão) -------------------------
   Cria/atualiza a aba "AUDITORIA APP" com um raio-x da planilha, para enxugá-la
   COM SEGURANÇA: cada aba, seu tamanho, quantas fórmulas tem, se o APP usa, e
   quais abas são citadas nas fórmulas das outras (para não apagar nada que
   alimenta o app). NÃO apaga nem altera nada — só relata.
   No editor do Apps Script, selecione "auditarPlanilha" e clique em Executar.
   Não precisa reimplantar o Web App. */
function auditarPlanilha(){
  var sheets = ss().getSheets();
  function usoApp(nome){
    var up = nome.toUpperCase();
    if (up.indexOf('TL') === 0) return 'LÊ + GRAVA (talhão)';
    if (up === 'PORTIFÓLIO') return 'LÊ + GRAVA (produtos)';
    if (up === 'ÁREA PLANTIO') return 'LÊ + GRAVA (talhões)';
    if (up === 'DRE ORÇADA') return 'LÊ (culturas / preço de venda)';
    if (up === 'CUSTO OPERAÇÃO') return 'LÊ (máquinas)';
    if (up === RETORNOS_SHEET) return 'GRAVA (retornos)';
    if (up === PRECOS_SHEET || up === 'PREÇOS') return 'Preços (Banco à parte)';
    if (up === 'AUDITORIA APP') return '(este relatório)';
    return '';
  }
  // 1 leitura por aba: dimensões + fórmulas da região usada
  var info = sheets.map(function(s){
    var lastR = s.getLastRow(), lastC = s.getLastColumn(), nForm = 0, forms = '';
    if (lastR > 0 && lastC > 0){
      var f = s.getRange(1, 1, lastR, lastC).getFormulas();
      for (var i = 0; i < f.length; i++) for (var j = 0; j < f[i].length; j++){ if (f[i][j]){ nForm++; forms += f[i][j] + '\n'; } }
    }
    return { name:s.getName(), maxR:s.getMaxRows(), maxC:s.getMaxColumns(),
      lastR:lastR, lastC:lastC, nForm:nForm, forms:forms.toUpperCase(), uso:usoApp(s.getName()) };
  });
  // detecta quem é citado nas fórmulas de quais abas (só referências LOCAIS)
  info.forEach(function(a){
    var refBy = [], n1 = a.name.toUpperCase();
    info.forEach(function(b){
      if (b.name === a.name || !b.forms) return;
      if (b.forms.indexOf("'" + n1 + "'!") >= 0 || b.forms.indexOf(n1 + '!') >= 0) refBy.push(b.name);
    });
    a.refBy = refBy;
  });
  var rows = [['ABA','Linhas (máx)','Colunas (máx)','Dados até lin.','Dados até col.','Fórmulas','Uso no APP','Citada nas fórmulas de','Sugestão']];
  info.forEach(function(a){
    var sug = a.uso ? 'MANTER (app usa)'
      : (a.refBy.length ? 'MANTER (alimenta: ' + a.refBy.join(', ') + ')' : '⚠ CANDIDATA A REMOVER — conferir');
    rows.push([a.name, a.maxR, a.maxC, a.lastR, a.lastC, a.nForm, a.uso || '—', a.refBy.join(', ') || '—', sug]);
  });
  var out = ss().getSheetByName('AUDITORIA APP') || ss().insertSheet('AUDITORIA APP');
  out.clear();
  out.getRange(1, 1, rows.length, 9).setValues(rows);
  out.setFrozenRows(1);
  try { out.autoResizeColumns(1, 9); } catch (e) {}
  try { ss().toast('Auditoria pronta na aba "AUDITORIA APP" (' + (rows.length - 1) + ' abas).', 'Pronto', 8); } catch (e) {}
  return 'ok';
}

/* ------------------------- v434: ORGANIZAR AS ABAS EM GRUPOS (menu 🌱 Planejamento) -------------------------
   NÃO renomeia nenhuma aba (o Code.gs e as fórmulas acham as abas pelo nome). Só ORDENA e COLORE as guias
   por grupo e, se pedido, ESCONDE as abas internas do app (KEY|JSON que ninguém edita à mão). Antes da 1ª
   mexida guarda como estava (ordem, cor, oculta) na propriedade ABAS_ANTES; "Desfazer" volta exatamente.
   Aba que não está em nenhum grupo fica depois dos grupos, na ordem em que estava, sem mudar de cor. */
var ABAS_GRUPOS_ = [
  { nome:'Base da safra',   cor:'#f6c344', abas:['ÁREA PLANTIO', 'PORTIFÓLIO', 'DRE ORÇADA', 'CUSTO OPERAÇÃO', 'PREÇOS'] },
  { nome:'Talhões',         cor:'#ffe08a', talhoes:true },
  { nome:'Notas e estoque', cor:'#f0a04b', abas:['NFE RECEBIDAS', 'NFE ITENS', 'DE-PARA NFE', 'PENDÊNCIAS RECEBIMENTO', 'CONFIG NFE', 'MOVIMENTAÇÃO ESTOQUE', 'COMPRAS APP', 'CONTAGENS APP', 'TRANSFERÊNCIAS APP', 'MOVIMENTOS APP', 'VENDAS'] },
  { nome:'Financeiro',      cor:'#4caf50', abas:['PRODUTORES', 'IMÓVEIS RURAIS', 'CONTRAPARTES', 'CONTAS BANCÁRIAS', 'TÍTULOS', 'BAIXAS', 'EXTRATO BANCO', 'DE-PARA BANCO', 'FECHAMENTOS'] },
  { nome:'Campo',           cor:'#4a90d9', abas:['REALIZADO APP', 'RECOMENDAÇÕES APP', 'RECOM LINKS', 'RETORNOS APP', 'PLANO OPS APP', 'MONITORAMENTO APP', 'OCORRENCIAS APP', 'STAND APP', 'AFERICOES APP', 'PRODUTIVIDADE APP', 'MISTURAS APP', 'BULAS APP', 'LIMITES APP', 'EXPERIMENTOS APP', 'RESULTADO APP'] },
  { nome:'Máquinas',        cor:'#8d8d8d', abas:['MÁQUINAS APP', 'ABASTECIMENTOS APP', 'OS MÁQUINAS APP', 'CHECKLIST APP', 'CONJUNTOS APP', 'MANUTENÇÃO MÁQUINAS'] },
  { nome:'Gestão e app',    cor:'#9b6bd1', abas:['TAREFAS APP', 'EQUIPE APP', 'USUÁRIOS APP', 'CONFIG APP', 'FECHAMENTOS SAFRA', 'BENS APP', 'ATIVIDADES APP', 'PREÇOS APP', 'CATÁLOGO EXTRA', 'AUDITORIA APP'] }
];
// abas internas (KEY|JSON escritas pelo app) que podem ficar escondidas sem atrapalhar ninguém — o Code.gs continua lendo e gravando nelas
var ABAS_INTERNAS_ = ['REALIZADO APP', 'RECOMENDAÇÕES APP', 'RECOM LINKS', 'RETORNOS APP', 'PLANO OPS APP', 'MONITORAMENTO APP', 'OCORRENCIAS APP', 'STAND APP', 'AFERICOES APP', 'PRODUTIVIDADE APP', 'MISTURAS APP', 'BULAS APP', 'LIMITES APP', 'EXPERIMENTOS APP', 'RESULTADO APP',
  'MÁQUINAS APP', 'ABASTECIMENTOS APP', 'OS MÁQUINAS APP', 'CHECKLIST APP', 'CONJUNTOS APP', 'TAREFAS APP', 'EQUIPE APP', 'FECHAMENTOS SAFRA', 'BENS APP', 'ATIVIDADES APP', 'PREÇOS APP', 'CATÁLOGO EXTRA', 'COMPRAS APP', 'CONTAGENS APP', 'TRANSFERÊNCIAS APP', 'MOVIMENTOS APP', 'DE-PARA NFE', 'DE-PARA BANCO'];
var ABAS_ANTES_PROP_ = 'ABAS_ANTES';
// ids das abas de talhão: coluna A da ÁREA PLANTIO (TL*/NV*), como o readBase_; sem ÁREA PLANTIO, o prefixo do nome
function abasTalhao_(){ var ids = {}; try { var A = sh('ÁREA PLANTIO'); if (A && A.getLastRow() > 1) A.getRange(2, 1, A.getLastRow() - 1, 1).getValues().forEach(function(r){ var id = S(r[0]), up = id.toUpperCase(); if (up.indexOf('TL') === 0 || up.indexOf('NV') === 0) ids[up] = 1; }); } catch (e) {}
  return ids; }
function abasEstado_(){ return ss().getSheets().map(function(s, i){ var cor = null; try { cor = s.getTabColor(); } catch (e) {} return { n:s.getName(), i:i, cor:cor || '', oculta:!!s.isSheetHidden() }; }); }
function abasGuardarAntes_(){ var p = PropertiesService.getScriptProperties(); if (p.getProperty(ABAS_ANTES_PROP_)) return false; p.setProperty(ABAS_ANTES_PROP_, JSON.stringify(abasEstado_())); return true; }
// move a aba para a posição pos (1-based). Aba escondida não pode ser ativada: mostra, move e esconde de novo
function abaMover_(s, pos){ var S0 = ss(); var oc = s.isSheetHidden(); if (oc) s.showSheet(); S0.setActiveSheet(s); S0.moveActiveSheet(pos); if (oc) s.hideSheet(); }
// plano: lista ordenada [{s, cor}] — grupos na ordem, depois o resto como estava
function abasPlano_(){ var todas = ss().getSheets(), porNome = {}; todas.forEach(function(s){ porNome[s.getName().toUpperCase()] = s; });
  var usados = {}, plano = [], tal = abasTalhao_();
  ABAS_GRUPOS_.forEach(function(g){
    if (g.talhoes){ todas.forEach(function(s){ var up = s.getName().toUpperCase(); if (!usados[up] && (tal[up] || (!Object.keys(tal).length && (up.indexOf('TL') === 0 || up.indexOf('NV') === 0)))){ usados[up] = 1; plano.push({ s:s, cor:g.cor, grupo:g.nome }); } }); return; }
    (g.abas || []).forEach(function(n){ var up = n.toUpperCase(), s = porNome[up]; if (s && !usados[up]){ usados[up] = 1; plano.push({ s:s, cor:g.cor, grupo:g.nome }); } }); });
  todas.forEach(function(s){ var up = s.getName().toUpperCase(); if (!usados[up]){ usados[up] = 1; plano.push({ s:s, cor:null, grupo:'' }); } });
  return plano; }
function organizarAbas(ocultarInternas){
  var guardou = abasGuardarAntes_(), plano = abasPlano_(), n = 0, coloridas = 0, ocultas = 0, internas = {}; ABAS_INTERNAS_.forEach(function(x){ internas[x.toUpperCase()] = 1; });
  plano.forEach(function(p, i){ try { abaMover_(p.s, i + 1); n++; } catch (e) { Logger.log('mover ' + p.s.getName() + ': ' + e); }
    if (p.cor){ try { p.s.setTabColor(p.cor); coloridas++; } catch (e) {} } });
  if (ocultarInternas === true){ var visiveis = plano.filter(function(p){ return !internas[p.s.getName().toUpperCase()]; }).length;
    if (visiveis > 0) plano.forEach(function(p){ if (internas[p.s.getName().toUpperCase()] && !p.s.isSheetHidden()){ try { p.s.hideSheet(); ocultas++; } catch (e) {} } }); }
  try { var primeira = plano.filter(function(p){ return !p.s.isSheetHidden(); })[0]; if (primeira) ss().setActiveSheet(primeira.s); } catch (e) {}
  var msg = 'Abas organizadas: ' + n + ' ordenada(s), ' + coloridas + ' colorida(s)' + (ocultarInternas === true ? ', ' + ocultas + ' interna(s) escondida(s)' : '') + (guardou ? '. Guardei como estava (menu → Desfazer).' : '.');
  Logger.log(msg); try { ss().toast(msg, 'Pronto', 8); } catch (e) {} return msg; }
function organizarAbasOcultando(){ return organizarAbas(true); }
function mostrarTodasAbas(){ var n = 0; ss().getSheets().forEach(function(s){ if (s.isSheetHidden()){ try { s.showSheet(); n++; } catch (e) {} } }); var msg = n + ' aba(s) mostrada(s).'; try { ss().toast(msg, 'Pronto', 6); } catch (e) {} return msg; }
function esconderAbasInternas(){ return organizarAbas(true); }
function desfazerOrganizacaoAbas(){
  var p = PropertiesService.getScriptProperties(), txt = p.getProperty(ABAS_ANTES_PROP_); if (!txt){ var m0 = 'Nada para desfazer: as abas ainda não foram organizadas por aqui.'; try { ss().toast(m0, 'Aviso', 6); } catch (e) {} return m0; }
  var antes = JSON.parse(txt), porNome = {}; ss().getSheets().forEach(function(s){ porNome[s.getName()] = s; });
  antes.sort(function(a, b){ return a.i - b.i; }); var pos = 1, n = 0;
  antes.forEach(function(a){ var s = porNome[a.n]; if (!s) return; try { if (s.isSheetHidden()) s.showSheet(); abaMover_(s, pos); pos++; try { s.setTabColor(a.cor || null); } catch (e) {} n++; } catch (e) { Logger.log('desfazer ' + a.n + ': ' + e); } });
  antes.forEach(function(a){ var s = porNome[a.n]; if (s && a.oculta){ try { s.hideSheet(); } catch (e) {} } });
  p.deleteProperty(ABAS_ANTES_PROP_);
  var msg = 'Abas de volta como estavam (' + n + ').'; Logger.log(msg); try { ss().toast(msg, 'Pronto', 8); } catch (e) {} return msg; }
// menu da planilha (gatilho simples: aparece ao abrir o arquivo; não precisa de implantação nova)
function onOpen(){ try { SpreadsheetApp.getUi().createMenu('🌱 Planejamento')
    .addItem('Organizar abas (ordenar e colorir por grupo)', 'organizarAbas')
    .addItem('Organizar abas e esconder as internas do app', 'organizarAbasOcultando')
    .addItem('Mostrar todas as abas', 'mostrarTodasAbas')
    .addItem('Desfazer organização (voltar como estava)', 'desfazerOrganizacaoAbas')
    .addSeparator()
    .addItem('Auditoria da planilha (aba AUDITORIA APP)', 'auditarPlanilha')
    .addToUi(); } catch (e) {} }

/* ------------------------- ENXUGAR LINHAS/COLUNAS VAZIAS (rodar à mão) -------------------------
   Remove as linhas e colunas VAZIAS que sobram ao final de cada aba (deixa uma
   folga de segurança). Reduz o tamanho do arquivo sem apagar dado nem fórmula.
   Respeita o piso das abas de faixa fixa: talhões TL* até a linha 451 e
   PORTIFÓLIO até a 433 (que o app usa por posição). NÃO apaga abas.
   No editor, selecione "enxugarVazios" e Executar. Não precisa reimplantar. */
function enxugarVazios(){
  var sheets = ss().getSheets(), tocou = [];
  sheets.forEach(function(s){
    var up = s.getName().toUpperCase();
    var pisoLin = (up.indexOf('TL') === 0) ? 451 : (up === 'PORTIFÓLIO' ? 433 : 0);
    var lastR = Math.max(s.getLastRow(), pisoLin, 1) + 20;   // folga de 20 linhas
    var lastC = Math.max(s.getLastColumn(), 1) + 3;          // folga de 3 colunas
    var delR = 0, delC = 0;
    if (s.getMaxRows() > lastR){ delR = s.getMaxRows() - lastR; s.deleteRows(lastR + 1, delR); }
    if (s.getMaxColumns() > lastC){ delC = s.getMaxColumns() - lastC; s.deleteColumns(lastC + 1, delC); }
    if (delR || delC) tocou.push(s.getName() + ' (-' + delR + ' lin, -' + delC + ' col)');
  });
  var msg = tocou.length ? ('Enxugado: ' + tocou.join(' · ')) : 'Nada a enxugar.';
  Logger.log(msg);
  try { ss().toast(msg, 'Pronto', 8); } catch (e) {}
  return msg;
}

/* ------------------------- GERAR PLANILHA LIMPA (rodar à mão) -------------------------
   Cria uma planilha NOVA, enxuta e 100% no formato do app, já preenchida com os dados
   ATUAIS (produtos, talhões, planos, máquinas, preços de venda). Fica só com as abas que
   o app usa e nas posições certas.

   Como usar:
   1) No editor do Apps Script, selecione "gerarPlanilhaLimpa" e clique em Executar.
      (autorize na 1ª vez). O link da nova planilha aparece no Log e num aviso (toast).
   2) Abra a nova planilha > Extensões > Apps Script > cole ESTE MESMO Code.gs > Salvar.
   3) Implantar > Nova implantação > App da Web (Executar como: Você | Acesso: Qualquer
      pessoa) > copie a URL /exec.
   4) No app, tela Sincronizar, troque a URL. Pronto.

   Preço AUTOMÁTICO: a coluna VALOR do PORTIFÓLIO puxa o preço da aba local "PREÇOS"
   por fórmula (VLOOKUP local, sem IMPORTRANGE). A aba PREÇOS é preenchida quando o
   app publica os preços (tela Preços → "Publicar preços").

   Controle de estoque (base pronta):
   - PORTIFÓLIO ganha ESTOQUE (entradas/manual), CONSUMO (soma das saídas das
     recomendações) e SALDO (= ESTOQUE - CONSUMO).
   - Aba "MOVIMENTAÇÃO ESTOQUE" = razão de entradas/saídas. As SAÍDAS já entram
     sozinhas quando o operador dá baixa numa recomendação. As ENTRADAS ficam para
     o módulo de compras (futuro) — a estrutura já está pronta. */
function gerarPlanilhaLimpa(){
  var D = readData();
  var nb = SpreadsheetApp.create('Planejamento Safra ' + (D.safra || '') + ' — LIMPA');
  var lixo = nb.getSheets()[0];   // aba padrão, removida no final

  // ---- MOVIMENTAÇÃO ESTOQUE (razão de entradas/saídas) — criada antes p/ as fórmulas do PORTIFÓLIO ----
  var MV = nb.insertSheet(MOV_SHEET);
  MV.getRange(1, 1, 1, 7).setValues([['DATA/HORA','TIPO','PRODUTO','UN','QTD','ORIGEM','OBS']]);
  MV.setFrozenRows(1);
  garantirPrecosBancoIn(nb);   // aba local "PREÇOS" (preenchida pelo app; VLOOKUP local)

  // ---- PORTIFÓLIO (cabeçalho na linha 3; dados a partir da 4) ----
  // S=VALOR (preço automático, do Banco de Preços) · T=ESTOQUE (entradas/manual) ·
  // U=EM PEDIDO · V=CONSUMO (saídas somadas das recomendações) · W=SALDO (T-V)
  var P = nb.insertSheet('PORTIFÓLIO');
  P.getRange(1, 1).setValue('PORTIFÓLIO — produtos');
  var phdr = blank(23);
  phdr[0]='EMPRESA'; phdr[1]='CLASSE'; phdr[2]='PRODUTO'; phdr[3]='ATIVO'; phdr[5]='UN';
  phdr[18]='VALOR'; phdr[19]='ESTOQUE'; phdr[20]='EM PEDIDO'; phdr[21]='CONSUMO (recom.)'; phdr[22]='SALDO';
  P.getRange(3, 1, 1, 23).setValues([phdr]);
  var prods = produtosMerged(D), prows = [];
  prods.forEach(function(p, i){
    var L = 4 + i;                              // linha 1-based na planilha
    var row = blank(23);
    row[0]=p.empresa||''; row[1]=p.classe||''; row[2]=p.produto||''; row[3]=p.ativos||''; row[5]=p.un||'';
    row[18]=precoFormula(L);                    // S VALOR — fórmula (preço automático)
    row[19]=p.estoque||0;                       // T ESTOQUE
    row[20]=p.pedido||0;                        // U EM PEDIDO
    row[21]=consumoFormula(L);                  // V CONSUMO (saídas das recomendações)
    row[22]='=$T'+L+'-$V'+L;                    // W SALDO = estoque - consumo
    prows.push(row);
  });
  if (prows.length) P.getRange(4, 1, prows.length, 23).setValues(prows);
  if (prods.some(function(p){ return N(p.custoIni) > 0; })){   // v272: CUSTO INICIAL (R$/un) numa coluna própria, pelo cabeçalho
    var cc = custoIniColOf(P); P.getRange(4, cc, prods.length, 1).setValues(prods.map(function(p){ return [N(p.custoIni) > 0 ? N(p.custoIni) : '']; })); }
  P.setFrozenRows(3);

  // ---- ÁREA PLANTIO (cabeçalho na linha 1; dados a partir da 2) ----
  var A = nb.insertSheet('ÁREA PLANTIO');
  A.getRange(1, 1, 1, 9).setValues([['ID','NOME','CULTURA','PRODUTIV.','ÁREA (ha)','','','CULTURA SAFRINHA','PROD. SAFRINHA']]);
  var arows = [];
  (D.talhoes || []).forEach(function(t){
    arows.push([t.id, t.nome||'', t.empreendimento||'', t.produtividade||0, t.area||0, '', '', t.emp_safrinha||'', t.prod_safrinha||0]);
  });
  if (arows.length) A.getRange(2, 1, arows.length, 9).setValues(arows);
  A.setFrozenRows(1);

  // ---- ABAS DOS TALHÕES (layout do original; B2=área, B3=cultura; operações 10..224 e 238..451) ----
  (D.talhoes || []).forEach(function(t){
    var s = nb.insertSheet(t.id);
    var plano = (D.planos && D.planos[t.id]) || { principal:[], safrinha:[] };
    var t2 = { id:t.id, nome:t.nome, area:t.area, empreendimento:t.empreendimento, produtividade:t.produtividade,
      emp_safrinha:t.emp_safrinha, prod_safrinha:t.prod_safrinha, plantio:plano.plantio || '', plantio_safrinha:plano.plantio_safrinha || '' };
    escreveAbaTalhao(s, t2, plano);
  });
  garantirCustoAreaPlantioIn(A);   // custo R$/ha por talhão na ÁREA PLANTIO

  // ---- DRE ORÇADA (o app só lê: nomes na linha 2, preço de venda na linha 7) ----
  var DR = nb.insertSheet('DRE ORÇADA');
  DR.getRange(2, 1).setValue('CULTURA');
  DR.getRange(7, 1).setValue('PREÇO VENDA');
  var emps = Object.keys(D.precos_cultura || {});
  for (var i = 0; i < emps.length && i < 14; i++){
    DR.getRange(2, 2 + i).setValue(emps[i]);
    DR.getRange(7, 2 + i).setValue(D.precos_cultura[emps[i]] || 0);
  }

  // ---- CUSTO OPERAÇÃO (máquinas; cabeçalho na 1, dados a partir da 2) ----
  var C = nb.insertSheet('CUSTO OPERAÇÃO');
  C.getRange(1, 1, 1, 13).setValues([['','MÁQUINA','IMPLEMENTO','CONJUNTO','LARGURA','VELOC.','EFIC.','HA/H','L/H','HM/HA','L/HA','CUSTO HM/HA','R$/HM']]);
  var crows = [];
  (D.maquinas || []).forEach(function(m){
    crows.push(['', m.maquina||'', m.implemento||'', m.conjunto||'', m.largura||0, m.velocidade||0, m.eficiencia||0,
      m.ha_h||0, m.l_h||0, m.hm_ha||0, m.l_ha||0, m.custo_hm_ha||0, m.rs_hm||0]);
  });
  if (crows.length) C.getRange(2, 1, crows.length, 13).setValues(crows);
  C.setFrozenRows(1);

  try { nb.deleteSheet(lixo); } catch (e) {}

  var url = nb.getUrl();
  Logger.log('Planilha limpa criada: ' + url);
  try { ss().toast('Planilha limpa criada! Link no Log (menu Execuções) ou abra: ' + url, 'Pronto', 20); } catch (e) {}
  return url;
}

/* ------------------------- PREENCHER PORTIFÓLIO (rodar à mão) -------------------------
   Preenche a aba PORTIFÓLIO desta planilha com os produtos do planejamento + do módulo
   Preços (Banco de Preços). Use quando a PORTIFÓLIO estiver vazia (os produtos estavam
   só no módulo Preços). Preserva estoque/pedido dos produtos já existentes.
   No editor, selecione "preencherPortifolio" e Executar. */
function preencherPortifolio(){
  var D = readData(), prods = produtosMerged(D);
  garantirPrecosBanco();   // aba local "PREÇOS" (preenchida pelo app; VLOOKUP local)
  var P = ss().getSheetByName('PORTIFÓLIO') || ss().insertSheet('PORTIFÓLIO');
  if (P.getMaxColumns() < 23) P.insertColumnsAfter(P.getMaxColumns(), 23 - P.getMaxColumns());
  P.getRange(1, 1).setValue('PORTIFÓLIO — produtos');
  var phdr = blank(23);
  phdr[0]='EMPRESA'; phdr[1]='CLASSE'; phdr[2]='PRODUTO'; phdr[3]='ATIVO'; phdr[5]='UN';
  phdr[18]='VALOR'; phdr[19]='ESTOQUE'; phdr[20]='EM PEDIDO'; phdr[21]='CONSUMO (recom.)'; phdr[22]='SALDO';
  P.getRange(3, 1, 1, 23).setValues([phdr]);
  var maxLimpar = Math.max(P.getLastRow() - 3, prods.length, 1);
  P.getRange(4, 1, maxLimpar, 23).clearContent();
  var prows = [];
  prods.forEach(function(p, i){
    var L = 4 + i, row = blank(23);
    row[0]=p.empresa||''; row[1]=p.classe||''; row[2]=p.produto||''; row[3]=p.ativos||''; row[5]=p.un||'';
    row[18]=precoFormula(L); row[19]=p.estoque||0; row[20]=p.pedido||0; row[21]=consumoFormula(L); row[22]='=$T'+L+'-$V'+L;
    prows.push(row);
  });
  if (prows.length) P.getRange(4, 1, prows.length, 23).setValues(prows);
  if (prods.some(function(p){ return N(p.custoIni) > 0; })){   // v272: CUSTO INICIAL (R$/un) numa coluna própria, pelo cabeçalho
    var cc = custoIniColOf(P); P.getRange(4, cc, prods.length, 1).setValues(prods.map(function(p){ return [N(p.custoIni) > 0 ? N(p.custoIni) : '']; })); }
  P.setFrozenRows(3);
  var msg = 'PORTIFÓLIO preenchida com ' + prods.length + ' produto(s).';
  Logger.log(msg); try { ss().toast(msg, 'Pronto', 10); } catch (e) {}
  return msg;
}

/* ------------------------- REFORMATAR TALHÕES (rodar à mão) -------------------------
   Reaplica o layout bonito (resumo no topo, cabeçalho azul, colunas e fórmulas de
   custo, subtotais) em TODAS as abas de talhão desta planilha, sem criar outra.
   Use na planilha limpa que já está em uso. Preserva os dados (lê o plano de cada
   aba antes de reescrever). No editor, selecione "reformatarTalhoes" e Executar. */
function reformatarTalhoes(){
  var D = readData(), n = 0, nomes = [];
  (D.talhoes || []).forEach(function(t){
    var s = ss().getSheetByName(t.id); if (!s) return;
    var plano = (D.planos && D.planos[t.id]) || { principal:[], safrinha:[] };
    escreveAbaTalhao(s, t, plano); n++; nomes.push(t.id);
  });
  garantirCustoAreaPlantio();   // custo R$/ha por talhão na ÁREA PLANTIO
  var msg = 'Reformatado(s) ' + n + ' talhão(ões): ' + nomes.join(', ');
  Logger.log(msg);
  try { ss().toast(msg, 'Pronto', 10); } catch (e) {}
  return msg;
}

/* ------------------------- CORRIGIR DOSES (rodar à mão) -------------------------
   Converte para NÚMERO as doses que ficaram como TEXTO (ex.: "0,04" ao colar da
   planilha antiga), em todas as abas de talhão. Resolve o #VALUE! do Total/Custo e
   faz o app ler a dose certa. Não reescreve a aba (mexe só na coluna Dose).
   No editor, selecione "corrigirDoses" e Executar. */
function corrigirDoses(){
  var sheets = ss().getSheets(), total = 0, tocou = [];
  sheets.forEach(function(s){ var up = s.getName().toUpperCase();
    if (up.indexOf('TL') !== 0 && up.indexOf('NV') !== 0) return;
    var c = corrigeColunaDose(s, 10, 224) + corrigeColunaDose(s, 238, 451);
    if (c){ total += c; tocou.push(s.getName() + ' (' + c + ')'); }
  });
  var msg = total ? ('Doses corrigidas (texto→número): ' + total + ' — ' + tocou.join(', ')) : 'Nenhuma dose em texto encontrada.';
  Logger.log(msg); try { ss().toast(msg, 'Pronto', 10); } catch (e) {}
  return msg;
}
function corrigeColunaDose(s, r0, r1){
  var top = Math.min(r1, s.getMaxRows()); if (top < r0) return 0;
  var rng = s.getRange(r0, 9, top - r0 + 1, 1), vals = rng.getValues(), changed = 0, dirty = false;
  for (var i = 0; i < vals.length; i++){
    var v = vals[i][0];
    if (typeof v === 'string' && v.trim() !== ''){
      var t = v.trim(), num = N(t);
      if (num !== 0 || t === '0' || t === '0,0' || t === '0.0'){ vals[i][0] = num; changed++; dirty = true; }
    }
  }
  if (dirty) rng.setValues(vals);
  return changed;
}
// lista de produtos combinando o PORTIFÓLIO do planejamento + o portfólio do módulo
// Preços (Banco de Preços). Assim a aba PORTIFÓLIO não fica vazia quando os produtos
// estão cadastrados só no módulo Preços.
function produtosMerged(D){
  var map = {}, ordem = [];
  function add(p){ var nome = S(p.produto); if (!nome || map[nome]) return;
    map[nome] = { empresa:S(p.empresa), classe:S(p.classe), produto:nome, ativos:S(p.ativos), un:S(p.un),
      estoque:N(p.estoque), pedido:N(p.pedido), custoIni:N(p.custoIni) }; ordem.push(nome); }
  (D.produtos || []).forEach(add);
  var pa = D.precos_app && D.precos_app.safras;
  if (pa) Object.keys(pa).forEach(function(sf){ var s = pa[sf] || {};
    (s.refs  || []).forEach(function(r){ add({ produto:r.produto, classe:r.classe }); });
    (s.itens || []).forEach(function(it){ add({ produto:it.produto, classe:it.classe, empresa:it.empresa }); });
  });
  return ordem.map(function(k){ return map[k]; });
}
// array de n posições em branco
function blank(n){ var a = []; for (var i = 0; i < n; i++) a.push(''); return a; }
// preço: VLOOKUP LOCAL na aba "PREÇOS" da própria planilha (sem IMPORTRANGE — robusto).
// A aba PREÇOS é preenchida quando o app publica os preços (Preços → Publicar preços).
function precoFormula(L){
  return "=IFERROR(VLOOKUP($C" + L + ",'PREÇOS'!$A:$B,2,FALSE),0)";
}
// garante uma aba "PREÇOS" (local) com cabeçalho, para o VLOOKUP não quebrar antes de publicar
function garantirPrecosBancoIn(book){
  if (!book) return;
  var s = book.getSheetByName('PREÇOS');
  if (!s){ s = book.insertSheet('PREÇOS'); s.getRange(1,1,1,4).setValues([['PRODUTO','À VISTA','A PRAZO','SAFRA']]); s.setFrozenRows(1); }
}
function garantirPrecosBanco(){ garantirPrecosBancoIn(ss()); }

/* ------------------------- RELIGAR PREÇOS (rodar à mão) -------------------------
   Conserta o "não puxa preços": garante a aba local PREÇOS e reescreve as fórmulas
   da coluna VALOR do PORTIFÓLIO para buscar nessa aba (VLOOKUP local, sem IMPORTRANGE).
   Depois, no app: Preços → "Publicar preços" preenche a aba PREÇOS e o VALOR aparece.
   No editor, selecione "ligarPrecos" e Executar. */
function ligarPrecos(){
  garantirPrecosBanco();
  var P = ss().getSheetByName('PORTIFÓLIO');
  if (!P){ Logger.log('Sem aba PORTIFÓLIO'); return 'Sem PORTIFÓLIO'; }
  var last = P.getLastRow(), n = 0;
  if (last >= 4){ var nn = last - 3, cvals = P.getRange(4, 3, nn, 1).getValues(), f = [];
    for (var i = 0; i < nn; i++){ var L = 4 + i; f.push([ S(cvals[i][0]) ? precoFormula(L) : '' ]); if (S(cvals[i][0])) n++; }
    P.getRange(4, 19, nn, 1).setFormulas(f);   // col S = VALOR
  }
  var msg = 'VALOR religado em ' + n + ' produto(s) (busca local na aba PREÇOS). Agora, no app: Preços → Publicar preços.';
  Logger.log(msg); try { ss().toast(msg, 'Pronto', 15); } catch (e) {}
  return msg;
}
// fórmula do consumo (soma as SAÍDAS do razão de estoque para o produto da linha)
function consumoFormula(L){
  var t = "'" + MOV_SHEET + "'!";
  return '=SUMIFS(' + t + '$E:$E,' + t + '$C:$C,$C' + L + ',' + t + '$B:$B,"SAÍDA")';
}
// converte uma célula em número tolerando texto no padrão BR (fragmento de fórmula)
function numCell(ref){
  return '(IFERROR(VALUE(' + ref + '),IFERROR(VALUE(SUBSTITUTE(TO_TEXT(' + ref + '),".",",")),0)))';
}
// custo R$/ha do talhão da linha L da ÁREA PLANTIO (puxa o D1 da aba do talhão pelo id em A)
function custoHaFormula(L){ return '=IFERROR(INDIRECT("\'"&$A' + L + '&"\'!$D$1"),0)'; }
function custoTotalFormula(L){ return '=IFERROR($J' + L + '*$E' + L + ',0)'; }
// garante as colunas de custo (J=CUSTO R$/ha, K=CUSTO TOTAL R$) numa aba ÁREA PLANTIO
function garantirCustoAreaPlantioIn(A){
  if (!A) return;
  A.getRange(1, 10).setValue('CUSTO R$/ha');
  A.getRange(1, 11).setValue('CUSTO TOTAL R$');
  var last = A.getLastRow(); if (last < 2) return;
  var ids = A.getRange(2, 1, last - 1, 1).getValues(), jf = [], kf = [];
  for (var i = 0; i < ids.length; i++){ var L = 2 + i, id = S(ids[i][0]);
    jf.push([id ? custoHaFormula(L) : '']); kf.push([id ? custoTotalFormula(L) : '']); }
  A.getRange(2, 10, jf.length, 1).setFormulas(jf);
  A.getRange(2, 11, kf.length, 1).setFormulas(kf);
  fmt_(A.getRange(2, 10, jf.length, 2), 'R$ #,##0.00');
}
// versão para a planilha em uso (bound)
function garantirCustoAreaPlantio(){ garantirCustoAreaPlantioIn(sh('ÁREA PLANTIO')); }
/* Monta a aba de um talhão com as MESMAS colunas do app + resumo e custos:
   A=OPERAÇÃO · B=DAP (dias) · C=CLASSE · D=PRODUTO · E=DOSE/HA · F=UN ·
   G=PREÇO · H=CUSTO/HA · I=CUSTO TOTAL.
   Resumo no topo (Área, Produtividade, Cultura, Data de plantio, Custo R$/ha e R$/Sc).
   O app lê pelo cabeçalho (talColMap): B2=área, B3=cultura, B4=plantio, A=operação,
   B(op)=DAP, C=classe, D=produto, E=dose, F=unidade. */
var TAL_COLS = 9;
function escreveAbaTalhao(s, t, plano){
  if (s.getMaxRows() < 451) s.insertRowsAfter(s.getMaxRows(), 451 - s.getMaxRows());
  if (s.getMaxColumns() < TAL_COLS) s.insertColumnsAfter(s.getMaxColumns(), TAL_COLS - s.getMaxColumns());
  s.getRange(1, 1, 451, TAL_COLS).clearContent();
  s.getRange(1, 1, 451, TAL_COLS).setValues(talhaoMatrix(t, plano));
  estilizarTalhao(s);
}
function talhaoMatrix(t, plano){
  var N = 451, v = [];
  for (var i = 0; i < N; i++) v.push(blank(TAL_COLS));
  // ---- 1ª safra: resumo (linhas 1-4, o app lê B2/B3/B4), cabeçalho (9) e operações (10-224) ----
  resumoBloco(v, 1, (t.nome || t.id), t.area || 0, t.produtividade || 0, t.empreendimento || '', t.plantio || '', 10, 224, plano.ciclo);
  hdrRow(v, 9);
  preencheOps(v, plano.principal || [], 10, 17);
  // ---- safrinha: resumo (231-234), cabeçalho (237) e operações (238-451) ----
  resumoBloco(v, 231, (t.nome || t.id) + ' — Safrinha', t.area || 0, t.prod_safrinha || 0, t.emp_safrinha || '', t.plantio_safrinha || '', 238, 451, plano.ciclo_safrinha);
  hdrRow(v, 237);
  preencheOps(v, plano.safrinha || [], 238, 17);
  return v;
}
// bloco de resumo do talhão a partir da linha r (1-based): título, área, produtividade, cultura, plantio + custos
function resumoBloco(v, r, titulo, area, prod, cultura, plantio, opR0, opR1, ciclo){
  v[r + 3][0] = 'Ciclo (dias):';        v[r + 3][1] = ciclo || '';                                    // A{r+4} · B{r+4}
  v[r + 4][0] = 'Colheita estimada:';   v[r + 4][1] = '=IF(OR($B' + (r + 3) + '="",$B' + (r + 4) + '=""),"",$B' + (r + 3) + '+$B' + (r + 4) + ')';  // plantio + ciclo
  v[r - 1][1] = titulo;                              // B{r} título
  v[r - 1][2] = 'Custo estimado R$/ha';              // C{r}
  v[r - 1][3] = '=IFERROR(SUMIF($A' + opR0 + ':$A' + opR1 + ',"OPERA*",$H' + opR0 + ':$H' + opR1 + '),0)';  // D{r} total R$/ha
  v[r][0]     = 'Área:';                    v[r][1]     = area;                            // A{r+1} · B{r+1} (área)
  v[r][2]     = 'Produtividade estimada Sc/ha'; v[r][3] = prod;                            // C{r+1} · D{r+1}
  v[r + 1][0] = 'Empreendimento:';          v[r + 1][1] = cultura;                         // A{r+2} · B{r+2} (cultura)
  v[r + 1][2] = 'Custo estimado por Sc';    v[r + 1][3] = '=IFERROR($D' + r + '/$D' + (r + 1) + ',0)';  // C{r+2} · D{r+2}
  v[r + 2][0] = 'Data de plantio:';         v[r + 2][1] = plantio;                         // A{r+3} · B{r+3} (plantio)
}
// cabeçalho da tabela (mesmas colunas do app) na linha row
function hdrRow(v, row){
  var hdr = ['OPERAÇÃO','DAP (dias)','CLASSE','PRODUTO','DOSE/HA','UN','PREÇO','CUSTO/HA','CUSTO TOTAL'];
  for (var c = 0; c < TAL_COLS; c++) v[row - 1][c] = hdr[c];
}
// 12 operações a cada BLK linhas; cabeçalho "OPERAÇÃO n" (+DAP) + itens + fórmulas de custo
function preencheOps(v, ops, base, BLK){
  for (var k = 0; k < 12; k++){
    var r = base + k * BLK, first = r + 1, last = r + BLK - 1;   // linhas 1-based
    var op = ops[k];
    var nome = (op && op.nome) ? String(op.nome) : '';
    if (nome.toUpperCase().indexOf('OPERA') !== 0) nome = 'OPERAÇÃO ' + (k + 1);
    v[r - 1][0] = nome;                                           // A operação
    v[r - 1][1] = (op && op.dap) ? op.dap : '';                   // B DAP (dias após plantio)
    v[r - 1][7] = '=SUM($H' + first + ':$H' + last + ')';         // H subtotal custo/ha
    v[r - 1][8] = '=SUM($I' + first + ':$I' + last + ')';         // I subtotal custo total
    var itens = (op && op.itens) || [];
    for (var i = 0; i < itens.length && i < BLK - 1; i++){
      var it = itens[i], rr = r + 1 + i;
      v[rr - 1][2] = it.classe || '';   // C classe
      v[rr - 1][3] = it.produto || '';  // D produto
      v[rr - 1][4] = it.dose || 0;      // E dose/ha
      v[rr - 1][5] = it.un || '';       // F unidade
    }
    // fórmulas nas linhas de item (guardadas por D vazio; dose/área tolerantes a texto)
    for (var L = first; L <= last; L++){
      var dose = numCell('$E' + L), area = numCell('$B$2');
      v[L - 1][6] = '=IF($D' + L + '="","",IFERROR(VLOOKUP($D' + L + ',PORTIFÓLIO!$C:$S,17,0),0))';   // G preço unit.
      v[L - 1][7] = '=IF($D' + L + '="","",' + dose + '*$G' + L + ')';                                // H custo/ha = dose × preço
      v[L - 1][8] = '=IF($D' + L + '="","",$H' + L + '*' + area + ')';                                // I custo total = custo/ha × área
    }
  }
}
// visual: cabeçalho azul, moldura, formatos R$ e realce das operações (1ª safra + safrinha)
function estilizarTalhao(s){
  var AZUL = '#1f3864', CINZA = '#c9d3dd';
  // resumos (1ª safra: 1-4 · safrinha: 231-234)
  s.getRange('B1').setFontWeight('bold').setFontSize(12);
  s.getRange('B231').setFontWeight('bold').setFontSize(12);
  s.getRange('A2:A4').setFontWeight('bold');
  s.getRange('A232:A234').setFontWeight('bold');
  s.getRange('C1:C3').setFontWeight('bold').setFontColor('#5a6f75');
  s.getRange('C231:C233').setFontWeight('bold').setFontColor('#5a6f75');
  fmt_(s.getRange('D1'), 'R$ #,##0.00'); s.getRange('D1').setFontWeight('bold');
  fmt_(s.getRange('D231'), 'R$ #,##0.00'); s.getRange('D231').setFontWeight('bold');
  fmt_(s.getRange('D3'), 'R$ #,##0.00');
  fmt_(s.getRange('D233'), 'R$ #,##0.00');
  // cabeçalhos azuis (linha 9 e 237)
  s.getRange('A9:I9').setBackground(AZUL).setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  s.getRange('A237:I237').setBackground(AZUL).setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  // formatos de número em toda a faixa de operações
  fmt_(s.getRange('B10:B451'), '0');           // DAP (inteiro)
  fmt_(s.getRange('E10:E451'), '#,##0.00');    // dose/ha
  fmt_(s.getRange('G10:I451'), 'R$ #,##0.00'); // preço / custo/ha / custo total
  s.getRange('A9:I224').setBorder(true, true, true, true, true, true, CINZA, SpreadsheetApp.BorderStyle.SOLID);
  s.getRange('A237:I451').setBorder(true, true, true, true, true, true, CINZA, SpreadsheetApp.BorderStyle.SOLID);
  try { s.setColumnWidth(4, 240); } catch (e) {}
  s.setFrozenRows(9);
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=REGEXMATCH($A10,"^OPERA")')
    .setBackground('#dce6f4').setBold(true).setRanges([s.getRange('A10:I451')]).build();
  s.setConditionalFormatRules([rule]);
}
