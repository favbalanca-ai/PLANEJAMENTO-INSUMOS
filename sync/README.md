# Sincronização App ↔ Planilha (Google Sheets)

O app é estático (roda no navegador). Para sincronizar com a sua planilha do
Google, publicamos um **Web App do Apps Script** vinculado a ela. A **planilha é
a verdade**: o app puxa dela e grava de volta apenas campos simples.

## Automática (padrão)
Com a URL salva e a chave **Sincronização automática** ligada (tela
**Sincronizar** do app), a sincronização acontece sozinha nos dois sentidos:

- **App → planilha:** ao editar algo, o app envia a mudança ~1,5 s depois.
- **Planilha → app:** o app puxa a planilha ao abrir e a cada ~45 s enquanto a
  aba está visível. Se nada mudou na planilha, ele **não** re-renderiza (não
  pisca a tela).

**Velocidade (cache em duas partes).** O `doGet` guarda os dados no cache do Apps Script
(`CacheService`) — parte BASE por até **30 min**, parte APP por até 5 min — em duas partes: **BASE** (portfólio, talhões/planos — lê as
abas de talhão —, DRE, máquinas, preços, equipe) e **APP** (compras, saídas, tarefas,
execução, resultados, limites, NF-e). Gravação do app que só mexe na parte APP limpa só
ela, então o próximo puxar não relê as abas de talhão. Edições de campo (dose, estoque,
área…) e preços limpam as duas. **Editar a planilha à mão** também limpa as duas (gatilho
simples `onEdit`, não precisa instalar). Todo `doPost` usa uma **trava** (`LockService`):
duas gravações ao mesmo tempo esperam a vez em vez de se atropelar (se passar de 45 s,
responde "planilha ocupada" e o app tenta de novo depois).

Um indicador no topo mostra o estado: 🟢 *Sincronizado*, 🟡 *Sincronizando…*,
🔴 *Erro* ou ⚪ *Auto desligado*. Os botões **Puxar agora / Enviar agora**
forçam a sincronização quando você quiser. Em conflito, a **planilha vence**
(o app puxa por cima das edições de campo locais).

## O que sincroniza
- **Puxar (planilha → app):** todos os dados (produtos, talhões, planos,
  preços, máquinas). Substitui o que está no app.
- **Preço de referência:** é um **ajuste local do app** (não vai para a
  planilha e não é apagado ao puxar), porque na planilha o preço vem de
  fórmula/importação. Editar o preço no app afeta os cálculos de valor/compra;
  para voltar ao preço da planilha, apague o campo.
- **Em pedido:** sincroniza com a coluna **EM PEDIDO** da `PORTIFÓLIO` (criada
  automaticamente e localizada pelo cabeçalho — você pode mover a coluna).
- **Enviar (app → planilha):** **dose, estoque, em pedido, área, produtividade**,
  **1ª cultura (empreendimento), 2ª cultura (safrinha) e produtividade da
  safrinha**, **troca de produto** de um insumo base, **insumos adicionados**
  (grava classe/produto/dose na primeira linha vazia do bloco da operação) e
  **insumos removidos** (limpa a linha do insumo). Depois de enviar mudanças de
  insumo, o app puxa a planilha automaticamente para reconciliar (evita duplicar
  ou fazer o item ressurgir).
- **Fica só no app (não é enviado):** operações, talhões e máquinas **criados**
  no app, e os **ajustes de máquina** (largura/velocidade) — na planilha esses
  valores vêm de fórmulas/cadastro, então gravá-los quebraria as fórmulas.
  (No sentido planilha → app, tudo isso é lido normalmente.)

## Aferições do Campo (aba `AFERICOES APP`)
- Tipo de gravação **`__afericao`** (módulos Campo e Planejamento): o app manda todas as aferições e a
  planilha guarda por chave (KEY|JSON|ATUALIZADO, o `_u` mais novo vence), criando a aba se faltar.
- Colunas legíveis ao lado: **DATA · TALHÃO · TIPO · MÁQUINA · IMPLEMENTO · RESULTADO · SITUAÇÃO**
  (o RESULTADO é o resumo calculado no app, ex.: `200 L/ha · 6 bico(s) · CV 2,8%`). Excluídas ficam com
  SITUAÇÃO = **EXCLUÍDA** (para não voltarem de outro aparelho).
- Vem de volta no puxar como **`afericoes_app`** (parte APP). Enquanto o Code.gs antigo estiver publicado,
  o app guarda as aferições no aparelho e mostra o aviso para atualizar; depois sobem sozinhas.

## Contagem de stand (aba `STAND APP`)
- Tipo de gravação **`__stand`** (Campo e Planejamento), mesmo formato das aferições (KEY|JSON|ATUALIZADO,
  `_u` mais novo vence) + colunas **DATA · TALHÃO · ATIVIDADE · DENSIDADE (pl/ha) · PLANTAS/M · CV (%) ·
  % DA META · RESULTADO · SITUAÇÃO**. Volta no puxar como **`stand_app`**. As contagens antigas, que antes
  ficavam só no aparelho, sobem na primeira sincronização depois de atualizar o Code.gs.

## Anotações e ocorrências (aba `OCORRENCIAS APP`) e fotos do Campo
- **`__ocorrencia`** (Campo e Planejamento): anotações e ocorrências climáticas, de manutenção/melhorias e de
  solo/fertilidade, mesmo formato KEY|JSON|ATUALIZADO + colunas **DATA · TALHÃO · TIPO · ATIVIDADE · EVENTO ·
  SITUAÇÃO · AÇÃO / ANOTAÇÃO · ESTÁDIO · PERÍODO · FOTOS · QUEM · REGISTRO**. Volta como **`ocorrencias_app`**.
- **`__campoFoto`**: recebe a foto já reduzida pelo app (JPEG ~1280 px) e grava na pasta **“Fotos do Campo”**,
  criada ao lado da planilha no Drive. O arquivo fica com **“qualquer pessoa com o link pode ver”** (para os
  outros celulares abrirem a foto); o link vai na coluna FOTOS. Uma foto por pedido.

## Estimativa de produtividade (aba `PRODUTIVIDADE APP`)
- **`__produtividade`** (Campo e Planejamento), formato KEY|JSON|ATUALIZADO + colunas **DATA · TALHÃO · ATIVIDADE ·
  ESTÁDIO · AMOSTRAGEM · PMS (g) · FATOR CORREÇÃO (%) · PL/HA ESTABELECIDAS · PL/HA PRODUTIVAS · GRÃOS/PLANTA ·
  PLANTAS · SC/HA · QUEM · REGISTRO**. As plantas amostradas (nós, vagens, grãos / fileiras × grãos) ficam no
  JSON. Volta como **`produtividade_app`**.

## Bulas dos produtos (aba `BULAS APP`) e PDFs no Drive
- **`__bula`** (Preços, Planejamento e Campo): uma ficha por produto (KEY = nome do produto), formato
  KEY|JSON|ATUALIZADO + colunas **PRODUTO · INGREDIENTE ATIVO · CONCENTRAÇÃO · pH CALDA · DOSE MÍN · DOSE MÁX ·
  UN DOSE · CARÊNCIA (dias) · REENTRADA (h) · CLASSE TOX. · GRUPO / MODO DE AÇÃO · FORMULAÇÃO · REGISTRO MAPA · EMBALAGEM · BULA · FISPQ · OBS · REGISTRO**
  (EMBALAGEM = tamanho + unidade, ex.: "5 L" / "15 kg" — usada para arredondar o volume por tanque; FORMULAÇÃO e
  REGISTRO MAPA vêm do botão "Buscar no catálogo MAPA" da bula — o registro é gravado como texto, para não perder o
  zero à esquerda).
  Volta como **`bulas_app`** (também no puxar do módulo Preços). Pode editar na planilha: o merge é por chave e o
  mais recente vence.
- **`__bulaArquivo`**: recebe a bula ou a FISPQ em PDF (até 8 MB) e grava na pasta **“Bulas”** ao lado da
  planilha (`driveArquivo_`, a mesma rotina das fotos do Campo); o link vai para a ficha (colunas BULA / FISPQ).
- **`__bulaBaixar`** `{url, tipo}`: a planilha baixa o PDF do link com `UrlFetchApp` (só aceita arquivo que começa
  com `%PDF`, até 15 MB, resposta 200), grava na pasta "Bulas" e responde `arquivo:{url,id,nome,kb}`; erro vem em
  `msgs`. Não invalida o cache.
- **`__bulaIa`** (v351; v382): lê o PDF da bula com a IA. Na v382 a resposta pedida ficou enxuta (alvos só pelo nome
  comum, até 15 por cultura, sem nome científico — bulas de herbicida estouravam o limite de saída e o JSON vinha
  cortado); JSON cortado é reparado (`_jsonRepara_`); se mesmo assim falhar, a planilha refaz a leitura só com a
  ficha e as doses das 8 principais culturas e devolve `aviso`. Erros HTTP da API voltam com a mensagem real.

## Revisão fase 2 — planilha rápida de verdade (Code.gs, out/2026)
- **Gravação incremental nas abas KEY|JSON** (`writeMapIncr_`, usada por `writeMapApp` e `writeMapAppLeg_`): lê só
  KEY e ATUALIZADO, atualiza a linha de quem mudou e acrescenta as chaves novas no fim. Antes, cada envio relia e
  regravava a aba inteira. Cai no caminho completo quando a aba é nova/tem cabeçalho diferente, quando KEY virou
  número (conserto) ou com mais de 80 mudanças. Registro com JSON acima de 49 mil letras é **recusado com aviso**
  em `msgs` (o resto grava) — antes estourava o limite da célula e travava o tipo inteiro.
- **Trava do `doPost` não segura upload**: `__campoFoto`, `__bulaArquivo`, `__bulaBaixar`, `__nfeFoto` rodam sem a
  trava (só Drive/UrlFetch); o `tryLock` caiu de 45 s para 20 s. O payload é lido antes da trava.
- **Banco de preços e SST fora da leitura fria da base**: `precos_app` e `equipe_sst` são chaves próprias do cache
  com TTL de 6 h (`APP_TTL_`); `__precos` continua limpando tudo na hora. A leitura da equipe para em 600 linhas.
- **Checagem leve sem MD5 do pacote**: `?h=1` responde o MD5 dos **carimbos** das partes do cache (`pa_<k>_ts`,
  gravados a cada releitura) + usuário logado (`cacheStamps_`). Parte invalidada/vencida → `frio`. Cache gravado
  por versão antiga ganha carimbo na primeira leitura (`cacheCarimbaFaltantes_`). Pedaços de cache de 30 mil letras.
- **Datas no fuso da planilha** (`tz_()` = `getSpreadsheetTimeZone()`) em todos os `formatDate` e em `dateISO`.
  `sync/appsscript.json` com `America/Sao_Paulo` (opcional: colar se o projeto mostrar o manifesto).
- Recusas (sessão vencida/sem permissão) não invalidam o cache; o conserto leve da NF-e invalida as chaves de NF-e.
- **Fase 3:** `writeRealizadoApp` (aba REALIZADO APP) também usa `writeMapIncr_` — o app passou a mandar só as
  operações que mudaram (envio delta), e a planilha grava só essas linhas. Cai no caminho completo (merge por `_u`)
  nos mesmos casos dos outros mapas.

## Permissões (appsscript.json)

- v305: `autorizarPermissoes` explica a falha. Se o Google ainda não perguntou pelas permissões declaradas, imprime o
  **link de autorização** (`ScriptApp.getAuthorizationInfo`) para abrir e aceitar todas as caixinhas. Se já concedeu
  tudo o que o manifesto declara e internet/Gmail falharam, o manifesto está sem esses escopos: colar o
  `sync/appsscript.json` e rodar de novo.

O manifesto `sync/appsscript.json` lista **todas** as permissões que o `Code.gs` usa (planilha, Drive, internet para
a IA e a planilha da balança, Gmail/e-mail para capturar notas e enviar o fechamento, gatilhos). Se o projeto do Apps
Script tiver um `appsscript.json` sem essa lista (ou com uma lista menor), o Google **não pede** as permissões novas e
`autorizarPermissoes` mostra `internet: Exception…` / `gmail: Exception…`. Nesse caso: ⚙️ Configurações do projeto →
"Mostrar o arquivo de manifesto" → colar este arquivo por cima → salvar → executar `autorizarPermissoes` e aceitar.

## WhatsApp nas etiquetas (v299)

- `__cadFin` tipo **maquinas** `{whats}` → `configAppGravar_('WHATSAPP MAQUINAS', …)`; `readConfigApp` devolve
  `maquinas.whats` (só dígitos). É o número que entra no QR das etiquetas; os abastecimentos importados da conversa
  sobem como os outros (`__abastecimento` / `__osMaq`, ids `wa:…`).

## DANFE em PDF (v346)

- `capturarNfe` (NFe/Entrada e pasta extra) aceita `.pdf`: `nfeLerPdf_`. Se o nome tem a chave (44 dígitos com DV) e
  ela já está na NFE RECEBIDAS → "duplicada" sem gastar IA. Senão a IA (`_danfeIa_`: mesmo modelo, com o PDF como
  `document` em base64, até 8 MB) devolve chave, nº, série, emissão, emitente, destinatário, itens, total, parcelas e
  forma de pagamento; `_danfeSaneia_` confere DV, números BR, datas dd/mm/aaaa e descarta item sem descrição;
  `_danfeXml_` monta um `nfeProc` mínimo (protNFe cStat 100, `infCpl` "DANFE em PDF lido por IA — confira os
  valores. …") e `processarXmlNfe(xml, 'pdf')` segue o caminho normal. O arquivo vai para `NFe/XML/AAAA-MM/{chave}-danfe.xml`
  (nome diferente do oficial). Sem `ANTHROPIC_KEY` ou sem chave/itens legíveis → Rejeitados com o motivo.
- **XML oficial depois do PDF** (`nfeXmlSubstituiPdf_`): salva `{chave}-nfe.xml`, troca FILE ID e ORIGEM → "… (xml)".
  A classificar/ignorada → atualiza fornecedor, nº, emissão, valor, tipo, itens e zera a IA (reclassifica com os dados
  oficiais). Já recebida/em trânsito → só OBS: "⚠ XML oficial com total X ≠ PDF Y — conferir" (ou "valores iguais").
  Devolve `casada`.
- O app nunca aprova em um toque uma nota de ORIGEM "pdf".

## Nota de despesa (v345)

- Nada novo no `doPost`: o app manda o `__nfeClassifica` de sempre com `status: RECEBIDA`, todos os itens `ignorar`,
  `categoria` (Alimentação, Escritório / limpeza, Veículos…) e `obs: "despesa: …"`. `nfeClassifica_` grava os itens
  como IGNORAR (nada entra no razão) e `finTitulosDaNota_` cria o título a pagar na categoria.
- `writeDeParaNfe` aceita `destino: despesa` com `cprod: *despesa` (a nota inteira do fornecedor é despesa; a coluna
  MÁQUINA guarda a categoria). `readDeParaNfe` já devolvia DESTINO/MÁQUINA.
- A lista de categorias da sugestão de IA do extrato (`bancoIa_`) ganha Alimentação, Escritório / limpeza e Veículos.

## Pasta extra de XML (v344)

- CONFIG NFE ganha `PASTA EXTRA` (ID ou link de outra pasta do Drive; pode repetir a linha) e `PASTA EXTRA DIAS` (60).
  `setupNfe` cria as duas linhas se faltarem. Caso de uso: a pasta do ano (`2026`) onde a automação do e-mail salva os
  anexos em `mês/Geral/Notas Fiscais`. A pasta precisa estar **compartilhada com a conta da planilha** (leitor basta).
- `nfeLerPastasExtra_` (chamada por `capturarNfe` depois da NFe/Entrada): desce até 6 níveis em todas as subpastas (v442; antes só nas
  criadas/alteradas no prazo), lê `.xml`/`.zip` alterados no prazo e ainda não lidos (`NFE_ARQ_FEITOS`), com
  `processarXmlNfe(txt, 'pasta extra')`. **Nunca move nem apaga** (os arquivos são da automação). Limite de 150 pastas por
  busca; o que sobrar fica para a próxima (`parcial`). Sem acesso à pasta → erro "compartilhe a pasta com a conta desta
  planilha".
- `NFE_ARQ_FEITOS` passa a guardar 150 ids com hora em segundos: com 300 a propriedade passava de 9 KB e a gravação
  falhava em silêncio (os arquivos de outra conta na Entrada eram relidos a cada 15 min — caíam como "duplicada").
- A captura devolve `extra {pastas, xml, novas}` e `nfe_lista` traz `pasta.extra` (quantas pastas extras configuradas).

## Link da pasta NFe/Entrada no app (v343)

- `nfe_lista` passa a devolver `pasta: {raiz, entrada, nome}` (ids do Drive, lidos de `nfeConfig_` + `nfePastas_`).
  O app mostra "📂 Pasta NFe/Entrada" na tela Notas. Sem Code.gs novo o campo vem vazio e o app só esconde o link.

## Checklist pré-uso do operador (v340)

- Aba nova **`CHECKLIST APP`** (`KEY|JSON|ATUALIZADO` + DATA, HORA, MÁQUINA, OPERADOR, HORÍMETRO, RESULTADO,
  PROBLEMAS, ITENS, OBS, OS, FOTOS, REGISTRO), criada no primeiro envio. Payload `__checklist` (`writeChecklistApp`,
  merge por chave/`_u`; excluídos ficam `del` → REGISTRO "EXCLUÍDO"). Chave de leitura `checklist_app` (pacotes
  **maquinas** e **campo**; invalidada pelo `__checklist`). Quem grava: módulos maquinas e campo.
- `__campoFoto` passa a aceitar o módulo **maquinas** (fotos do checklist vão para a mesma pasta "Fotos do Campo").
- A OS corretiva que o checklist abre sobe pelo `__osMaq` de sempre (campo `ckId` dentro do JSON).

## Stand e aferições não sincronizavam (v336)

- Em `APP_LER_`, as entradas `afericoes_app` e `stand_app` estavam no fim da linha de um comentário (`// v278: …`)
  desde 6/11 e por isso não existiam: a planilha devolvia as duas partes `null`, o app entendia que as abas
  `STAND APP` / `AFERICOES APP` não existiam e não enviava nem puxava contagens de stand e aferições. Corrigido.
  Regra: comentário de fim de linha só depois do ÚLTIMO item da linha. Checagem rápida:
  `grep -nE "//.*[a-z_]+_app:function" sync/Code.gs` tem que vir vazio.

## Preços mesclados por registro (v334)

- `PREÇOS APP` ganhou as colunas **ATUALIZADO** (carimbo `_u` em ms) e **STATUS** (`EXCLUÍDO` = lápide).
  `writePrecosSheet` **mescla** o que chega com o que está na aba: por safra, item pela chave do produto e
  referência por classe|produto (maiúsculas/espaços ignorados); `_u` maior vence; registro que só a aba tem continua;
  exclusão só por lápide (`safra.excl = {itens:{chave:carimbo}, refs:{…}}` vindo do app, ou `del:true`). Lápides
  com mais de 120 dias saem da aba. `readPrecosSheet` devolve `_u` e `del` (o app apaga o registro ao receber a
  lápide mais nova). Planilha antiga (10 colunas) é lida normalmente.

## Fotos do campo pela planilha (v333)

- `doGet ?acao=drive_arquivo&tipo=fotos&id=…` devolve a foto da pasta **Fotos do Campo** (ao lado da planilha) em
  base64 (`DRIVE_TIPOS_.fotos`, até 8 MB, `drivePasta_('fotos')`). O app usa isso para compartilhar as fotos como
  arquivo pelo WhatsApp: o navegador não consegue baixar do Drive direto (CORS). Mesma permissão dos contornos
  (token da NF-e, sessão com módulo campo/admin, ou planilha sem login exigido).

## Monitoramento de pragas, doenças e daninhas (v328)

- Aba nova **`MONITORAMENTO APP`** (`KEY|JSON|ATUALIZADO` + DATA, TALHÃO, CATEGORIA, ALVO, NÍVEL, UNIDADE, LIMIAR, AÇÃO,
  EFICÁCIA, LAT, LNG, PRECISÃO (m), QUEM, OBS, REGISTRO), criada no primeiro envio. Payload `__monit` (`writeMonitApp`,
  merge por chave/`_u`; excluídos ficam `del`). Chave de leitura `monit_app` (pacotes planejamento e campo; invalidada
  pelo `__monit`). É a base do mapa de calor do app (lat/lng + nível/limiar).
- As ocorrências (`OCORRENCIAS APP`) passam a trazer `lat/lng/acc` dentro do JSON quando o celular capturou a posição
  (sem coluna nova).

## Foto/PDF do app não subia para o Drive (v326)

- Havia **duas funções `driveArquivo_`**: a que grava arquivo do app no Drive (foto do campo, bula em PDF) e, desde a
  v255, a que LÊ um arquivo da pasta do Drive (folha ☁️ Drive). No Apps Script a última declaração vence, então
  `campoFoto_`/`bulaArquivo_` caíam na função de leitura e voltavam `arquivo não encontrado no Drive` (o app via `ok 0`).
  A de leitura virou `driveArquivoLer_`. Foto da nota (`nfeFoto_`) e comprovante (`finArquivo_`) não passavam por ela.
- `__bulaArquivo`, `__finArquivo` e `__nfeFoto` sem link agora respondem `fail:1` com o motivo, como `__campoFoto`.
- Regra: **não repetir nome de função** no `Code.gs` (`grep -oE "^function [A-Za-z0-9_]+" sync/Code.gs | sort | uniq -d`
  tem que vir vazio).

## Fotos e erros do doPost (v323)

- `__campoFoto` sem link (`driveArquivo_` devolve `{url:'', erro}`) agora responde `fail:1` com `msgs:['foto: …']`
  — antes era `ok 0` sem motivo e o app reenviava a foto para sempre.
- Exceção dentro do `doPost` / `gravaUm_` (`catch`) conta como falha (`fail++`, `erro na planilha: …`). Antes a
  resposta vinha `ok 0` sem `fail`, o app entendia como gravado e descartava o pendente. Payload que não é JSON
  também responde `fail:1`.

## Renomear / mesclar produto (v366)

`__renomearProduto: {de, para, apagar}` (só administrador quando há login; `GRAVA_MOD` admin) → `renomearProduto_`.
Troca o nome **inteiro** (ignora maiúsculas e espaços nas pontas, nunca um pedaço) em:

- **PORTIFÓLIO**: o novo existe → estoque (T), EM PEDIDO e CUSTO INICIAL do antigo passam para o novo quando ele não
  tem; a linha antiga é apagada (`apagar` padrão) ou zerada. O novo não existe → a linha do antigo é renomeada.
- **MOVIMENTAÇÃO ESTOQUE** (coluna PRODUTO), **DE-PARA NFE** e **NFE ITENS** (PRODUTO APP), **PREÇOS** local (se o
  novo ainda não tem preço lá) e a coluna PRODUTO das **abas dos talhões** (`_renColuna_`).
- Abas KEY|JSON (`_renAba_` + `_renJson_`): REALIZADO APP (chaves de `baixa`/`ts.baixa`), COMPRAS APP, MISTURAS APP,
  CONTAGENS APP, TRANSFERÊNCIAS APP, RECOM LINKS, BULAS APP (também a KEY), CATÁLOGO EXTRA. Chave e texto iguais ao nome
  são trocados; se os dois nomes estavam na mesma baixa/contagem, as quantidades somam. Cada registro mexido ganha `_u`
  e ATUALIZADO novos, para os celulares aceitarem a versão da planilha (o puxar só troca quando `_u` é maior).
  MISTURAS APP e BULAS APP são regravadas pelos seus `write*` para refazer as colunas legíveis.
- Resposta `out.renomear = {de, para, abas:{aba: n}, total}`; mexe na base → cache inteiro limpo.

## Ponte BioFábrica — estoque de biológicos (v364)

O app BioFábrica fala com a **mesma URL /exec** do Planejamento. Não cole nenhum script separado na planilha: ele
apagaria ou duplicaria o `Code.gs` (`doGet`, `doPost`, `movSheet_`…). Tudo aqui é ramo novo; o fluxo do app não muda.

- **Token**: propriedade do script `BIOFABRICA_TOKEN` (criada sozinha na primeira chamada; Apps Script →
  Configurações do projeto → Propriedades do script). É o que a BioFábrica precisa receber, junto com a URL /exec.
  Não usa login nem o token da NF-e.
- **Ler saldo**: `GET …/exec?acao=biofabrica&token=…` → `{ok, biologicos:[{nome, unidade, saldo, saldoFA, saldoFE}], ts}`;
  ou `POST {fn:'getEstoque', token}` → `{ok, data:{biologicos}}`. Só produtos da classe **BIOLÓGICOS** do portfólio
  (`bioProdutos_` lê o pacote em cache; `bioSaldos_` = ESTOQUE inicial + entradas − saídas do razão, total e por fazenda).
- **Movimentar**: `POST {fn:'movimentar', token, mov:{id, tipo:'ENTRADA'|'SAÍDA', produto, qtd, un, data, origem, obs,
  local:'FA'|'FE', custo}}` → `bioMovimentar_`: recusa produto que não é biológico do portfólio e quantidade inválida;
  grava uma linha no razão com ORIGEM `BioFábrica · <origem ou baixa/beneficiado> [#bio:<id>]`, OBS, VALOR (se vier
  `custo`) e LOCAL (sem `local` = `ESTOQUE_PADRAO_`); reenviar o mesmo `id` substitui (`movDeleteBySources_`).
  Resposta `{ok, data:{id, tipo, produto, qtd, local, saldo, saldoFA, saldoFE}}` e `aviso` quando a saída deixa o saldo
  negativo (não bloqueia). Invalida só `movimentacao` no cache.
- **Lote com custo (v365)**: `POST {fn:'lote', token, lote:{id, data, local, produto, volume, ingredientes:[{produto, qtd,
  custo?}], outros:[{nome, valor}], obs}}` → `bioLote_`. Preço do acabado = (Σ ingrediente qtd × custo + Σ outros) ÷ volume.
  Ingrediente do portfólio (qualquer classe) dá baixa no razão ao **custo médio do Planejamento** (`bioCustoMedio_`, mesma
  conta do app: estoque inicial × custo inicial/última nota/preço de referência, entradas ao valor da nota, saídas ao custo
  médio da data, lido de `bioRazaoLinhas_`) ou ao `custo` informado. Ingrediente que não está no portfólio mas tem
  linhas no razão (ex.: nota lançada com outro nome) também dá baixa, ao custo médio das notas dele (ajuste sugerido pela
  BioFábrica; `fonte:'estoque'`). Nomes casam ignorando maiúsculas e espaços (`_bioKey_`). Ingrediente que não está em
  lugar nenhum só entra no custo e **precisa** vir com `custo`. Qualquer ingrediente sem preço → `{ok:false, error}` e
  nada é gravado (o preço nunca sai incompleto). Grava uma SAÍDA por ingrediente (ORIGEM `BioFábrica · Lote <id> · ingrediente`, OBS "para <acabado>") e uma
  ENTRADA do acabado (ORIGEM `BioFábrica · Lote <id>`, OBS com a composição, VALOR UNIT = custo unitário), todas com a
  mesma etiqueta `[#bio:<id>]`: reenviar substitui o lote inteiro. Resposta `{ok, data:{id, produto, volume, local,
  custoTotal, custoUnit, saldo, ingredientes:[{produto, qtd, un, custo, valor, fonte, estoque}], composicao}}`.
- `readMovimentacao` devolve `bio:[{id, data, tipo:'E'|'S', produto, un, qtd, origem, obs, local, vu}]` (linhas cujo
  ORIGEM começa com "BioFábrica") para o extrato do app. Essas linhas são ENTRADA/SAÍDA comuns: contam no saldo,
  no `porLocal` e no CONSUMO do PORTIFÓLIO como qualquer outra.

## Contagem física / ajuste de inventário (v362)

- `__contagem` (mapa `{id:{id, data, local, status, quem, obs, itens:{produto:{qtd}}, ajustes:[{produto, un, qtd(±),
  custo, sist, cont}], fechadaEm, del, _u}}`, módulos planejamento/admin, vai no lote) → `writeContagens_`: ignora
  versão mais antiga, apaga as linhas `[#id]` do razão e, se a contagem está **fechada**, regrava um ajuste por produto:
  qtd > 0 = **ENTRADA**, qtd < 0 = **SAÍDA** (quantidade positiva), ORIGEM "Ajuste de inventário dd/mm/aaaa [#id]",
  OBS quem · obs, valor pelo custo médio, LOCAL = estoque da contagem (unificada → `ESTOQUE_PADRAO_`). Aberta, reaberta
  ou excluída = só apaga as linhas. Registro saneado na aba **CONTAGENS APP**; `contagens_app` em `APP_TODAS_`/
  `APP_LER_`/`MOD_DADOS`; `__contagem` invalida `movimentacao` e `contagens_app`.
- Os ajustes são ENTRADA/SAÍDA comuns: entram no total unificado, no `porLocal` e a SAÍDA entra no CONSUMO do
  PORTIFÓLIO (a planilha acompanha).

## Movimentos avulsos de estoque (v384)

- **`__movAvulso`** (Planejamento, Campo e Admin): mapa `id → {id, tipo, data, local, produto, un, qtd, custo, valor,
  pessoa, obs, ref, quem, del, _u}`, merge pelo `_u` (`writeMovAvulsos_`). Tipos: `emp_rec` (entrada), `emp_ced`
  (saída), `dev_env` (saída, `ref` = empréstimo recebido), `dev_rec` (entrada, `ref` = empréstimo cedido), `venda`
  (saída), `compra` (entrada), `outro_e`, `outro_s`.
- Cada movimento vira **1 linha** na `MOVIMENTAÇÃO ESTOQUE`: TIPO ENTRADA/SAÍDA, ORIGEM "Empréstimo recebido · Felipe
  [#mv…]", OBS (quem · "vendido por R$ …" / "pago R$ …" · observação), VALOR UNIT = custo (custo médio do app; na
  compra sem custo, valor ÷ qtd), LOCAL da fazenda. Reenviar substitui (`movDeleteBySources_`); `del:true` apaga a
  linha e deixa a lápide na aba **MOVIMENTOS APP** (KEY|JSON), que volta como `movimentos_app`.

## Transferência de estoque entre fazendas (v361)

- `__transferencia` (mapa `{id:{id, data, de, para, itens:[{produto, un, qtd, custo}], obs, quem, del, _u}}`, módulos
  planejamento/campo/admin; vai no lote) → `writeTransferencias_`: ignora versão mais antiga que a da aba, apaga as
  linhas `[#id]` do razão e regrava 2 por item: **TRANSF. SAÍDA** (LOCAL = origem) e **TRANSF. ENTRADA** (LOCAL =
  destino), ORIGEM "Transferência FA → FE [#id]", OBS = quem · obs, valor pelo custo médio mandado pelo app. `del:true`
  só apaga e deixa a lápide. Registro saneado na aba **TRANSFERÊNCIAS APP** (KEY|JSON); `transferencias_app` em
  `APP_TODAS_`/`APP_LER_`/`MOD_DADOS`; `__transferencia` invalida `movimentacao` e `transferencias_app`.
- `readMovimentacao`: TIPO que começa com "TRANSF" entra só no `porLocal` (entradas/saidas da fazenda), nunca no total
  unificado; as fórmulas de CONSUMO do PORTIFÓLIO (só "SAÍDA") também não o contam.

## Dois estoques: coluna LOCAL no razão e ESTOQUE na ÁREA PLANTIO (v360)

- `MOV_COLS` ganhou **LOCAL** (FA = Água Viva, FE = Espora), criada pelo cabeçalho como VALOR UNIT/VALOR TOTAL
  (`movSheet_`/`movLayout_`); `movAppendRows_` grava o índice 9 da linha nela. `entradaRows_` usa `ent.local` e
  `writeSaida` usa `sd.local`; sem local (ou inválido) vale `ESTOQUE_PADRAO_` = FA. `writeComprasApp` guarda `local`
  no registro da COMPRAS APP.
- `readMovimentacao` devolve, além de `entradas`/`saidas` (total, como antes), `porLocal:{FA:{entradas,saidas},
  FE:{…}}`, `padrao` e o `local` em cada devolução. Linha sem LOCAL ou com valor estranho conta como FA. Planilha sem a
  coluna continua lendo normalmente (tudo em FA).
- ÁREA PLANTIO: coluna **ESTOQUE** (FA/FE; vazio = automático pelo prefixo), achada pelo cabeçalho e criada depois de
  CUSTO TOTAL quando falta (`areaPlantioColEstoque_`). `readData` devolve `estoque` em cada talhão; a edição
  `estoque` (`applyAreaPlantio`) grava; `applyAddTalhao` grava quando o talhão novo já vem com a escolha.
- As fórmulas do PORTIFÓLIO (CONSUMO/SALDO) não mudam: continuam somando as duas fazendas.

## Parecer da IA sobre a mistura de tanque (v357)

- `__misturaIa` `{id, cultura, alvo, calda, adjuvante, produtos:[{produto, ativo, classe, formulacao, tipo, ph, conc,
  grupo, obs, dose, un}], regras:[…], historico}` (sem trava; módulos campo/planejamento/precos; não invalida cache)
  → `misturaIa_`: exige 2+ produtos e a `ANTHROPIC_KEY`; manda à IA (`IA_MODELO`, `max_tokens` 3000, sem
  `temperature`) as fichas das bulas, a calda, a cultura, os avisos das regras do app e o histórico, com formato fixo
  de resposta `{risco, resumo, pares:[{a,b,risco,motivo,fazer}], ordem, ph, avisos}`.
- `_misturaIaSaneia_`: risco só baixo/medio/alto ("moderado" vira medio; vazio = pior par); pares e ordem só com os
  nomes enviados (casa sem diferenciar maiúsculas e por nome parcial único; par repetido ou com produto estranho sai);
  ordem incompleta não vale; textos cortados; até 4 avisos. Resposta: `ok:1, parecer:{…, modelo}` ou `fail:1` com o
  motivo. **Nada é gravado na planilha**: o app guarda o parecer na recomendação e, ao aprovar, o risco vai na
  mistura (aba MISTURAS APP, campo `compat`).

### Aba convertida em Tabela: o erro diz qual aba (v501 · Code.gs 2026.12.02-r)

- `_tabelaErro_(name, e)`: `writeMapApp` e `writeMapAppLeg_` embrulham o erro "Não é possível definir o formato de número das
  células em uma coluna com tipo" (aba convertida em **Tabela** no Sheets: `setValues` de texto numa coluna tipada falha) em
  "a aba "X" foi convertida em Tabela… botão direito → Converter em intervalo". O script não desfaz a Tabela.
- Nada muda nas abas. **Cole o arquivo no Apps Script e crie uma Nova versão na implantação em uso.**

### Insumo na linha do título da operação (v499 · Code.gs 2026.12.02-q)

- `opByIndex` (gravação de dose, troca, add/remove de insumo) passa a incluir a linha-cabeçalho "OPERAÇÃO n" no corpo
  quando ela tem produto — igual ao `readOpsArr` (leitura). Antes, um produto nessa linha (linha apagada à mão na aba)
  fazia leitura e gravação contarem insumos diferentes: dose na linha errada, troca "não localizada", edição pendente eterna.
- Nada muda nas abas. **Cole o arquivo no Apps Script e crie uma Nova versão na implantação em uso.**

### Gravação não cai mais por formato de número; resposta por edição (v498 · Code.gs 2026.12.02-p)

- `fmt_(range, formato)`: todo `setNumberFormat` passa por ele, com try/catch. Aba convertida em **Tabela** no Sheets
  (colunas com tipo) recusa formato com "Não é possível definir o formato de número das células em uma coluna com tipo" e
  isso derrubava o lote inteiro (Tarefas, Operações, Recomendações… tudo 0). Formato é cosmético: a gravação segue.
- `applyEditsBatch` numera as edições (`__i`) e `_erroEd_` devolve `out.erros=[{i,msg}]` — o app mostra a mensagem ao lado da
  edição pendente certa.
- Mensagens de dose e troca dizem o nome da operação e os insumos que a aba tem ali.
- Nada muda nas abas. **Cole o arquivo no Apps Script e crie uma Nova versão na implantação em uso.**

### Baixar bula/FISPQ pelo link como navegador (v495 · Code.gs 2026.12.02-o)

- `bulaBaixar_`: o `UrlFetchApp.fetch` passa a enviar cabeçalhos de navegador (User-Agent, Accept, Accept-Language) — sites
  de fabricante (Syngenta, Bayer, Corteva…) costumam responder 403 ao robô padrão do Google. Se a resposta não for PDF mas
  uma página HTML, procura o primeiro `href` terminado em `.pdf` (absoluto, relativo ou `//`) e baixa esse. Mensagens de erro
  explicam o código (403 = bloqueou o acesso automático, 404 = link não existe) e mandam salvar o PDF e usar "Anexar PDF".
- Nada muda nas abas. **Cole o arquivo no Apps Script e crie uma Nova versão na implantação em uso.**

### Antagonismo × sinergismo por grupo químico (v489 · Code.gs 2026.12.02-n)

- `REGRAS_GRUPO_`: regras por mecanismo de ação (HRAC / FRAC / IRAC) anexadas ao prompt de `misturaIa_` — antagonismos
  (ACCase × auxínico / bentazona / PROTOX / ALS / glifosato; glifosato × cátions e micronutrientes; químico × biológico;
  piretroide e organofosforado em pH alto), fitotoxicidade (sulfonilureia × organofosforado no milho; cúpricos em calda ácida)
  e sinergismos (triazol + estrobilurina, SDHI + estrobilurina, atrazina + HPPD, paraquate + diurom, multissítio + sistêmico,
  piretroide + neonicotinoide). A IA aplica a regra a todos os produtos do grupo, não só ao nome citado.
- Resposta: cada par ganha `tipo` (antagonismo | sinergismo | fitotoxicidade | fisico_quimica | nenhum) e `grupo`; novo
  `grupos:[{produto, grupo}]` com o mecanismo de cada produto. `_misturaIaSaneia_` normaliza o tipo, derruba o risco de
  sinergismo para baixo, marca risco alto sem tipo como físico-química e só aceita grupos de produtos da calda. A segunda
  chamada compacta (caldas grandes) mantém os pares com sinergismo.
- Nada muda nas abas. **Cole o arquivo no Apps Script e crie uma Nova versão na implantação em uso.**

### Baixa parcial (v476 · Code.gs 2026.12.02-m)

- `__retorno` ganha `parcial` (0/1), `tanques` e `area`; `writeRetorno` grava nas colunas 11–13 da RETORNOS APP
  (TANQUES, ÁREA (ha), PARCIAL — cabeçalho criado quando falta) e `readRetornos` devolve `tanques`, `area`,
  `parcial` ao app. As saídas de cada etapa chegam pelo `__saida` normal com id `<recom>-e<n>` (idempotente por
  etapa, via `movDeleteBySource`). Nada mais muda na planilha.

### Fotos da embalagem no lugar do PDF (v470 · Code.gs 2026.12.02-l)

- `__bulaIa` e `__fispqIa` aceitam `imgs:[{b64, mime}]` (até 6 fotos JPEG/PNG, ≤ 6 MB cada, 18 MB no total) —
  `_iaImagens_` vira blocos `image` na mensagem à IA, no lugar do bloco `document` do PDF. O resto (prompt,
  sanitização, retorno) é igual.

### Composição do fertilizante (v469 · Code.gs 2026.12.02-k)

- `bulaIa_` em modo rótulo devolve também `comp:[{nome, conc, grupo}]` (os `ingredientes` do rótulo), que o app
  transforma no cadastro de nutrientes e componentes da ficha (`comp` no JSON da BULAS APP). Nada muda na planilha.

### Rótulo de fertilizante / adjuvante (v467 · Code.gs 2026.12.02-j)

- `__bulaIa` aceita `tipo:"rotulo"`: `bulaIa_` usa um prompt de rótulo / ficha técnica (nutrientes e componentes como
  `ingredientes`, registro MAPA em texto, natureza física, densidade, `ph_produto`, doses por cultura, obs de
  mistura), 6000 tokens. `_bulaIaSaneia_(d, produto, rotulo)`: sem exigir ingrediente ativo; formulação pela
  natureza física quando falta; devolve `fqRotulo {ph, phNum, densidade, estado, obsMistura, fonte:"rótulo"}`, que o
  app guarda em `fq` quando não há FISPQ. Bula sem ingrediente ativo é relida automaticamente como rótulo (aviso).

### Parecer cortado em caldas grandes (v464 · Code.gs 2026.12.02-i)

- `misturaIa_`: `max_tokens` = 2500 + 450 por par (máx. 12000); JSON cortado passa por `_jsonRepara_`; se ainda
  falhar, 2ª chamada com prompt compacto (só pares com risco médio/alto, textos de até 90 caracteres, 4000 tokens).
  Erros dizem o motivo (cortada no limite de N tokens / fora do formato com o início do texto). `aviso` vai em
  `out.msgs` junto com o parecer.

### FISPQ lida pela IA (v463 · Code.gs 2026.12.02-h)

- `__fispqIa` `{produto, b64 | url (Drive), nome}` (mesmos módulos, sem trava e sem invalidar cache, como `__bulaIa`)
  → `fispqIa_`: abre o PDF (arquivo ou Drive), pede à IA só as seções que pesam na mistura (3, 9, 10, 7 e 2) e devolve
  `{fispq:{estado, ph, phNum, densidade, solubilidade, viscosidade, pontoFulgor, inflamavel, corrosivo, oxidante,
  composicao, solventes, incompativeis, reacoes, armazenamento, obsMistura}, resumo}`. `_fispqIaSaneia_`: textos
  cortados, listas até 12, booleanos em texto normalizados, pH médio da faixa (ignora "1%"). **Nada é gravado**: o app
  guarda em `fq` na ficha da bula (BULAS APP, coluna JSON).
- `misturaIa_`: cada produto leva `fispq` (pH, densidade, solubilidade, ponto de fulgor, perigos, solventes,
  materiais incompatíveis, reatividade, obs) e o prompt manda usá-la como fonte principal da compatibilidade.

### Veredito da calda inteira (v462 · Code.gs 2026.12.02-g)

- O prompt pede primeiro a avaliação da **calda completa** (todos os produtos, doses e volume) e só depois os
  pares. Resposta ganha `veredito` (`aprovada` | `cuidados` | `nao_recomendada`), `pontos` (até 5 pontos-chave da
  calda inteira) e `jarra` (o que observar no teste da jarra); `max_tokens` 3500.
- `_misturaIaSaneia_`: veredito em texto livre vira uma das 3 opções (não/separado → `nao_recomendada`;
  cuidado/ressalva → `cuidados`; aprovada/viável → `aprovada`); sem veredito, deriva do risco. `pontos` até 6
  itens de 160 caracteres; `jarra` até 200. O app mostra o veredito em destaque e trata pareceres antigos (sem
  veredito) derivando do risco. Nada muda na planilha.

## Correção: IA recusava com "temperature is deprecated" (v352)

- Os modelos Claude 5 (o app usa `claude-haiku-5-5`) respondem HTTP 400 a qualquer valor de `temperature` diferente do
  padrão. As quatro chamadas à IA (`bulaIa_`, `_danfeIa_`, `bancoIa_`, `nfeIaClassificar_`) mandavam `temperature:0`;
  o parâmetro saiu. Sem isso a leitura da bula, do DANFE em PDF, do extrato e a classificação das notas falhavam.

## Bula em PDF lida pela IA + CATÁLOGO EXTRA (v351)

- `__bulaIa` `{produto, b64|url, nome}` (sem trava; módulos precos/planejamento/campo) → `bulaIa_`: pega o PDF do
  base64 ou do arquivo do Drive (id no link), confere "%PDF" e até 20 MB, manda à IA (`IA_MODELO`, `document` em
  base64, `max_tokens` 12000) com o formato fixo de resposta (marca, registro, titular, ingredientes, classe,
  formulação, tox, ambiental, modo de ação, grupo de resistência, pH, reentrada, embalagens, culturas com alvos,
  dose, calda, carência, nº de aplicações e intervalo, obs). `_bulaIaSaneia_` monta `bula` (campos de
  `BULA_CAMPOS` do app: dose mín = menor, dose máx = maior, carência = maior entre as culturas; tox "4 — texto"; grupo =
  classe · resistência · modo de ação) e `extra` (registro no formato do `produtos.json`: `r`, `m`, `f`, `ia`, `t`,
  `c`, `tox`, `amb`, `ma`, `cu` por nome, mais `alvos` por cultura, `doses` por cultura, `fonte`, `produto`, `_u`).
- O `extra` é gravado na aba **CATÁLOGO EXTRA** (KEY|JSON, `writeMapApp`; KEY `r:<registro>` ou `p:<produto>` quando
  a bula não traz registro). `catalogo_extra` entrou em `APP_TODAS_`/`APP_LER_` e em `MOD_DADOS` (precos,
  planejamento, campo, admin); `__bulaIa` invalida só essa chave.
- Resposta: `ok:1, bula, extra, resumo` (ou `fail:1` com o motivo: sem ANTHROPIC_KEY, arquivo não é PDF, link fora do
  Drive, IA sem ingrediente ativo…).

## Aprovação automática e caixa por produtor (v348)

- CONFIG NFE ganha (criadas pelo `setupNfe`, todas opcionais): **AUTO APROVAR** (NÃO), **AUTO VALOR MÁX** (50000),
  **AUTO CONFIANÇA** (90), **TRÂNSITO DIAS** (7) → `cfg.auto`, `cfg.autoMax`, `cfg.autoConf`, `cfg.transitoDias`.
- `nfeAutoDecide_(n, itens, ia, dep, cfg, prods, dobro, origem)` — decisão pura: aprova só quando AUTO APROVAR = SIM,
  veio de XML (não PDF), tipo VENDA, destinatário é produtor da fazenda, não é venda do produtor, valor ≤ máximo, IA
  disse `compra_insumo` com confiança ≥ mínimo (nota e itens), TODO item tem de-para lembrado deste fornecedor
  (Ignorar ou produto do portfólio; destino máquina/oficina/benfeitoria recusa) e nenhum item é entrada em dobro.
  Monta os itens no formato do `nfeClassifica_` com o custo real igual ao do app (`nfeItensGs_` agora lê vDesc,
  vFrete, vOutro, vIPI, vICMSST e vICMSDeson quando `indDeduzDeson` = 1).
- `nfeDobroGs_(n, usados)` — entrada em dobro vista pela planilha: outra nota RECEBIDA/EM TRÂNSITO de outro
  emitente, emitida até 60 dias antes ou depois, com o mesmo PRODUTO APP e QTD APP (±1%) nos NFE ITENS.
- `nfeAutoAprova_(chave)` — roda na captura (`capturarNfe`, logo depois da IA, dentro da trava) para cada nota nova:
  aprovada → `nfeClassifica_({status:'EM TRÂNSITO', por:'auto', itens, obs:'🤖 aprovada automaticamente: …'})`
  (itens + títulos a pagar); recusada com AUTO APROVAR ligado → OBS `não aprovou sozinha: motivo` (só se a OBS
  estava vazia). O resultado de cada nota vai no histórico da captura (`r.auto`).
- `nfeLista_` devolve `auto` (EM TRÂNSITO com a marca 🤖, últimos 7 dias, até 40) e `autoOn`.
- `nfeResumo_` devolve `porProdutor` {CPF: a classificar}, `transitoParado` (EM TRÂNSITO há ≥ TRÂNSITO DIAS desde
  CLASSIFICADA EM, até 20), `armazemSaiu` (EM TRÂNSITO com OBS 🚛, até 20), `autoHoje` e `autoOn`.
- USUÁRIOS APP ganha a coluna **PRODUTOR** (CPF/CNPJ): `_usuObj_`/`usuarioInfo_` devolvem `produtor` (vai no login e
  na lista), `usuariosSalva_` grava `salvar.produtor` (vazio = vê todas).

## Armazém geral à prova de entrada em dobro (v347)

- `nfeArmazemTextoGs_(fornecedor, natOp, tpNF, nfVenda)` — mesma regra do app: emitente com "ARMAZÉNS GERAIS /
  ARMAZÉM GERAL / DEPÓSITO FECHADO", ou natureza de depósito/retorno + NF de venda citada no `infCpl`. Nota de
  entrada (tpNF 0) → DEPOSITO; de saída → RETORNO_DEP. `nfeTipoNotaCompleto_` ganhou os parâmetros `fornecedor` e
  `nfVenda` e aplica a regra quando o CFOP é genérico (OUTRA / VASILHAME / INDUSTRIALIZACAO) e não há CFOP de compra.
  Assim a captura já marca IGNORADA (`nfeAutoIgnora_`) e liga à venda (`nfeArmazemLiga_`) mesmo com CFOP x949.
- `nfeClassifica_` **recusa** RECEBIDA / EM TRÂNSITO / A ENTREGAR para nota cujo TIPO está em `NFE_TIPO_NOTA_IGN_`
  (depósito, retorno de depósito, estorno) quando algum item vai para o estoque (`produto` sem `ignorar`), citando a
  NF de venda que está na OBS. `forcar` passa (reclassificação consciente); IGNORADA e despesa (itens todos Ignorar)
  passam. Protege contra app antigo em outro aparelho.
- `nfeMarcaArmazemRecebidas_()` — varredura do passado, chamada no conserto da captura: nota RECEBIDA cujo TIPO é
  de armazém/estorno **ou** cujo FORNECEDOR tem "ARMAZÉNS GERAIS", e que tem item no estoque (NFE ITENS com PRODUTO
  APP e QTD APP), ganha OBS `⚠ recebida como compra, mas é nota de armazém geral … desfaça o recebimento`. Não lê
  XML. O app mostra o alerta com o botão "↩ Desfazer recebimento" (`__nfeReabrir` com `recebida:true`, v319).
  Nota de serviço do armazém registrada como despesa (itens Ignorar) não é marcada.

## Desfazer recebimento (v319)

- `nfeReabrir_` aceita `recebida:true` (com `forcar`) para notas RECEBIDA / RECEBIDA SEM XML: além do que a v309 já
  desfazia (itens, títulos em aberto, apropriações, razão, contrato), apaga a compra do COMPRAS APP
  (`writeCompraApp({id, del:true})`), o diesel do tanque (`abastDaNotaApaga_`) e limpa RECEBIDA EM/POR. Depois relê o
  XML (`nfeLerGs_`): tipo em `NFE_TIPO_NOTA_IGN_` → STATUS IGNORADA com `nfeAutoIgnora_` e ligação (`nfeArmazemLiga_`
  / `nfeMarcaEstornada_`); senão A CLASSIFICAR com o TIPO atualizado. `doPost` devolve `reabrir:{status, obs, tipo}`.

## Fluxo do armazém geral (v318)

- `nfeLerGs_` devolve `entregaDoc`/`entregaNome` (bloco `entrega`) e `autXml` (CNPJs autorizados).
- `nfeAchaVenda_(t, n)`: acha a NF de venda da nota de depósito/retorno pelo nº citado nas observações + mesmo
  produtor (desempate: `autXml` contém o CNPJ emitente da venda); senão pela referência (retorno → nota de depósito →
  CHAVE REFERENCIADA dela). `nfeArmazemLiga_` grava a ligação (CHAVE REFERENCIADA da nota do armazém) e anota na
  venda EM TRÂNSITO/A CLASSIFICAR o passo (🏬 no armazém / 🚛 saiu — receber); OBS com ⚠ não é sobrescrita.
  Chamado na captura e em `nfeReavaliarVendas_`.
- `nfeChave_(chave)`: se a nota é DEPOSITO/RETORNO_DEP ligada a uma venda, devolve a **venda** com
  `viaArmazem:{chave, nNF, fornecedor, tipo}`. `__recebimento` com `viaArmazem` anota a nota do armazém como
  "entregue na fazenda em … — recebida pela NF de venda nº X".

## Armazém geral e estorno (v317)

- `CFOP_TAB_`: 501/502 → VENDA, 503/504 → DEVOLUCAO, 905/923/934 → DEPOSITO, 906/907 → RETORNO_DEP.
  `nfeTipoNotaCompleto_` recebe `finNFe`: 3 (ou natureza "estorno") → ESTORNO; DEPOSITO/RETORNO_DEP nunca viram
  RETORNO. `nfeLerGs_` devolve `finNFe` e `nfVenda` (NF de venda citada no infCpl do armazém).
- `NFE_TIPO_NOTA_IGN_` (ESTORNO, DEPOSITO, RETORNO_DEP): `nfeEhVendaProd_` devolve falso; a captura grava a nota
  como **IGNORADA** com `nfeAutoIgnora_` (motivo cita a nota anulada / a NF de venda a receber); `nfeMarcaEstornada_`
  põe "⚠ ESTORNADA pelo emitente — NF-e nº X anula esta nota" na nota referenciada (com o que fazer, conforme o
  status). `nfeReavaliarVendas_` aplica o mesmo às notas A CLASSIFICAR com TIPO OUTRA/VENDA PRODUTOR.
- `finTitulosDaNota_` não gera título para esses tipos; `nfeRecebimentoGrava_` devolve a OBS quando a nota está
  IGNORADA ("…receba essa, não esta").

## Devolução ao fornecedor (v316)

- `__nfeClassifica` com `status:'DEVOLVIDA'` e `saida:{data, origem, operador, itens:[{produto, un, real, custo}]}`:
  `nfeClassifica_` cancela os títulos da nota, apaga a compra do COMPRAS APP se existir (nota recebida por engano;
  `writeCompraApp({id, del:true})` tira a ENTRADA do razão pela mesma etiqueta) e grava as linhas **SAÍDA** com
  `writeSaida` (id = chave → `[#chave]` no ORIGEM, idempotente). `writeSaida` aceita `sd.origem` próprio
  ("Devolução ao fornecedor · NF-e nº · fornecedor").
- `readMovimentacao` devolve também `devol` (saídas com etiqueta de NF-e e ORIGEM começando por "Devolu"):
  `{chave, data, produto, un, qtd, nNF, forn, origem}` — o app lista no extrato e no custo médio.

## Troca e devolução com o fornecedor (v314)

- `nfeLerGs_` devolve `natOp` (natureza da operação) e `cfopCompra` (algum item com CFOP de venda/compra, faturamento
  ou remessa). `nfeTipoNotaCompleto_`: NF-e de **entrada** (`tpNF 0`) de terceiro sem CFOP de compra e sem ser só grão →
  TIPO **RETORNO** (fornecedor recebendo mercadoria de volta: troca, devolução); saída x949 com natureza
  "troca/reposição/substituição/garantia" → TIPO **TROCA**.
- `nfeEhVendaProd_`: a contranota (`tpNF 0` + produtor destinatário) só vale com `cfopCompra` (objeto sem o campo
  mantém a regra da v312). Entrada só de grão continua venda.
- `finTitulosDaNota_`: RETORNO/TROCA não geram título; XML "sem pagamento" (tPag 90) sem parcela também não.
- `nfeReavaliarVendas_` passa a reler também as notas A CLASSIFICAR com TIPO OUTRA (podem virar TROCA/RETORNO) e grava
  o motivo na OBS. A IA recebe `natureza_operacao`.

## Fase 5 (v313)

- NFE RECEBIDAS ganha a coluna **ITENS** (até 8 descrições do XML, gravadas na captura); `nfeLista_` devolve `xprods`.
- `conciliaGrava_` aceita `ate` (data final do extrato) e grava `EXTRATO ATE <CONTA>` na CONFIG APP; `readFinanceiro`
  devolve `extratoAte` (por conta) para o checklist do fechamento.

## Venda do produtor: regra (v312)

- `nfeEhVendaProd_(n, cfg, origem)`: produtor cadastrado emitindo, balança, CPF vendendo só grão, ou **NF-e de entrada
  (`tpNF = 0`)** com produtor como destinatário / só grãos. CFOP 1xxx numa nota de saída não vale (ERP do fornecedor).
  `nfeEhGrao_` descarta SEMENTE/FARELO/ÓLEO/ADUBO… `nfeReavaliarVendas_` (na captura, até 15 por vez) relê o XML das
  notas A CLASSIFICAR com TIPO "VENDA PRODUTOR" e devolve as que são compra.

## Revisão do Administrativo, fase 4 — segurança (v311)

- `temUsuarios_()` (cache 10 min): com usuários na aba USUÁRIOS APP, `doGet` sem sessão devolve o pacote sem
  `financeiro`/`vendas` e `doPost` recusa `__cadFin`, `__titulo`, `__baixa`, `__concilia`, `__fechamento`,
  `__finArquivo`, `__bancoIa` ("entre com seu login para mexer no Financeiro"). Sem usuários, nada muda.
- Token de sessão aceito em `payload.s` (corpo do POST); `cap.sCorpo:1` avisa o app para não mandar na URL.
- `writeRetorno` exige id existente em RECOM LINKS e corta obs/operador/itens. `_sstId`/`precosSS` leem
  `PLANILHA SST` e `BANCO PRECOS` da CONFIG APP antes das constantes.

## Revisão do Administrativo, fase 3 (v310)

- `conciliaGrava_`: avulso com `participante` (CPF/CNPJ); DE-PARA BANCO ganha a coluna **DOC**. `tituloGrava_` recalcula
  ABERTO/PARCIAL/PAGO dos títulos gravados. `finTitulosDaNota_` guarda vencimento/categoria/imóvel/obs/forma dos títulos
  ABERTOS com `QUEM ≠ nota` e reaplica ao recriar (`QUEM = nota (ajustes mantidos)`). `fechamentoEnviar_`: e-mail que
  falha não interrompe — registra "só salvo" com a pasta e devolve `erro`.

## Revisão do Administrativo, fase 2 (v309)

- `nfeClassifica_`: `ref` vazia não apaga a CHAVE REFERENCIADA; RECEBIDA não volta a EM TRÂNSITO/A ENTREGAR (salvo
  `forcar`); `reclass:true` mantém RECEBIDA EM/POR; `entrada` (payload da compra) é gravada no razão no mesmo pedido;
  IGNORADA apaga a entrada `[#chave]`. `nfeRecebimento_`: recusa receber de novo (salvo `refazer`/`semXml`); grava
  `entrada` junto. Captura "casada" (XML depois do recebimento): OBS com ⚠ e `finTitulosDaNota_`. `nfeReabrir_` com
  `forcar` reabre EM TRÂNSITO/A ENTREGAR (apaga NFE ITENS, cancela títulos, limpa MANUTENÇÃO e razão, recalcula o
  contrato). `nfeVenda_` desfazer relê o XML e devolve PRODUTOR/CNPJ EMITENTE/FORNECEDOR. `nfe_chave` devolve `maquina`
  por item. Cancelamento marca `del` nas entradas `abnf:<chave>:*` da ABASTECIMENTOS APP (`abastDaNotaApaga_`).

## Revisão do Administrativo, fase 1 (v308)

- `MODULOS_APP` ganha `maquinas` (o módulo não era liberável para operador). `configAppGravar_` limpa o pacote
  `config_app` do cache. `baixaGrava_` com `del` devolve a linha do EXTRATO BANCO a PENDENTE. IA: payload sem
  `doc_destinatario`; `iaSaneia_` mantém `fator:0` quando a IA não informou. Login: mesma mensagem para login
  inexistente e desativado.

## CFOP (v307)

- `CFOP_TAB_` / `nfeTipoCfopGs_` / `nfeTipoNotaGs_`: mesma tabela do app (3 últimos dígitos, entrada ou saída). A
  coluna TIPO da NFE RECEBIDAS ganha os tipos novos (COMBUSTIVEL, ATIVO, CONSUMO, BONIFICACAO, DEMONSTRACAO,
  CONSERTO, INDUSTRIALIZACAO, DEVOLUCAO, ENERGIA, SERVICO, VASILHAME). A IA recebe `tipo_pelo_cfop` como pista.

## Captura de NF-e: arquivos de outra conta do Google (v306)

- Depois de ler um XML da `NFe/Entrada`, `_nfeTiraDaEntrada_` tenta: lixeira → mover para `NFe/Lidos` (ou
  `Rejeitados`) → desligar da pasta (`removeFile`). "Access denied: DriveApp" acontece quando o arquivo é de outra
  conta (só o dono apaga). Se nada funcionar, o id do arquivo entra em `NFE_ARQ_FEITOS` (Propriedades do Script,
  300 mais recentes) e o laço pula esse arquivo nas próximas leituras — a nota já está na NFE RECEBIDAS.
- A mensagem de erro diz o passo (`não consegui ler / gravar / tirar da Entrada — …`). "Access denied" não é
  confundido com falta de escopo (o aviso de `autorizarPermissoes` só sai para "permission").

## Captura de NF-e: motivos claros e permissão (v304)

- `nfeTipoOutro_` diz o que é um XML que não é NF-e de produto (NFS-e, CT-e, NFCom, MDF-e, NF-e incompleta, raiz
  desconhecida); `nfeEventoNome_` dá nome aos eventos (carta de correção, manifesto…). Vão para `NFe/Rejeitados`.
- Na leitura da `NFe/Entrada`, o primeiro erro de permissão do Drive para a busca e registra um aviso só, com o
  número de arquivos que ficaram esperando (`SEM PERMISSÃO no Drive (n arquivo(s) esperando…)`); o Gmail é pulado.
  Resolve com `autorizarPermissoes`. `NFE_CAPTURA` ganha `totRej` e `totErr` (a lista salva é um recorte de 20/10).

## Conjuntos (aba `CONJUNTOS APP`, v302)

- Aba nova no padrão KEY|JSON, criada quando falta. Payload `__conjunto` → `writeMapApp(CONJ_SHEET, …)` (merge por
  chave, `_u` maior vence, `del:true` apaga). Pacote `conjuntos_app` entra nos módulos planejamento, campo, tarefas e
  máquinas; gravam planejamento, máquinas e campo (o select de máquina da execução muda o planejamento).
- Registros: `c:<CONJUNTO>` conjunto montado no app (máquina, implemento, operação, largura, velocidade, eficiência,
  L/h, R$/HM); `ov:<CONJUNTO>` edições de um conjunto da aba CUSTO OPERAÇÃO (`attr` com só o que mudou + `rs_hm`);
  `op:<TL>|<P3>` conjunto escolhido para a operação. A CUSTO OPERAÇÃO continua sendo a base dos conjuntos.
- v303: `ov:` pode trazer `oculto:true` (conjunto da CUSTO OPERAÇÃO escondido das listas do app; a linha da planilha
  fica como está). Nada muda no Code.gs.

## Máquinas, parte B (v296)

- `_manutDest_` aceita o destino **tanque** (diesel/Arla a granel): a linha vai para MANUTENÇÃO MÁQUINAS com
  DESTINO `tanque` e MÁQUINA "Tanque da fazenda"; a IA (`IA_DESTINOS`) também pode sugerir `tanque`. Os litros
  entram no tanque pelo app (ABASTECIMENTOS APP, `tipo:'entrada'`, id `abnf:<chave>:<item>`).

## Módulo Máquinas (v295)

- Três abas novas no padrão KEY|JSON (como EXPERIMENTOS APP), criadas quando faltam: **MÁQUINAS APP** (cadastro e
  plano de preventivas), **ABASTECIMENTOS APP** (abastecimentos e entradas no tanque; `tipo:'entrada'`) e
  **OS MÁQUINAS APP** (ordens de serviço). Payloads `__maqCad`, `__abastecimento` e `__osMaq` → `writeMapApp`
  (merge por `_u`, reenviar não duplica). Pacotes de leitura `maquinas_app`, `abast_app`, `os_app`; módulo
  `maquinas` em `MOD_DADOS` lê também `manutencao` (peças das notas) e `realizado_app` (horas do Campo).
- Gravação permitida aos módulos `maquinas` (tudo), `planejamento` (cadastro) e `campo` (abastecimento).

## Fechamento mensal (v292 — Fase C)

- Payload novo **`__fechamento`** `{ cpf, mes:'AAAA-MM', para, cc, assunto, corpo, anexos:[{nome,mime,b64}], resumo:{entradas,saidas,saldo,pendencias}, soSalvar }`
  → `fechamentoEnviar_`: salva os anexos em **Financeiro/Fechamentos/AAAA-MM** (ao lado da planilha; arquivos de
  mesmo nome são substituídos), envia por `GmailApp.sendEmail` (reserva `MailApp`) e grava uma linha na aba nova
  **FECHAMENTOS** (ID produtor|mês, MÊS, PRODUTOR, ENVIADO EM, PARA, CC, QUEM, ENTRADAS, SAÍDAS, SALDO, PENDÊNCIAS,
  PASTA). `soSalvar` guarda no Drive sem e-mail e não apaga um envio anterior do mesmo mês. `readFinanceiro` devolve
  `fechamentos`. Se o e-mail falhar, o erro pede para rodar **`autorizarPermissoes`** (permissão do Gmail).
- `nfeResumo_` passou a contar `emTransito` (notas EM TRÂNSITO) para o checklist.

## Conciliação bancária (v291 — Fase B)

- Payload novo **`__concilia`** `{ conta, produtor, itens:[{ fitid, data, valor, historico, doc, titulo? | novo?:{tipo,categoria,participanteNome,imovel} | ignorar?, refazer? }], regras:[{contem,tipo,categoria,participanteNome}] }`
  → `conciliaGrava_`. Ids **determinísticos** (conta + id da linha no banco): título avulso `bk:<conta>|<fitid>`, baixa
  `bb:<conta>|<fitid>`; reenviar o mesmo extrato não duplica (linha já CONCILIADA é pulada, salvo `refazer`). Títulos
  avulsos nascem com ORIGEM `banco`, DOC TIPO "Extrato bancário", vencimento = data do lançamento, e a baixa vem junto
  (ficam PAGO pelo `finRecalcTitulos_`). Nada muda nas baixas de hoje: só a coluna nova **BANCO ID** na aba BAIXAS.
- Abas novas (criadas quando faltam): **EXTRATO BANCO** (ID, CONTA, PRODUTOR, DATA, VALOR, HISTÓRICO, DOC, TÍTULO,
  STATUS CONCILIADO/IGNORADO/PENDENTE, BAIXA, IMPORTADO EM, QUEM) e **DE-PARA BANCO** (CONTÉM, TIPO, CATEGORIA,
  PARTICIPANTE): regras "histórico contém X → categoria". `readFinanceiro` devolve `extratoBanco` (180 dias) e
  `regrasBanco`.
- `__bancoIa` `{itens:[{historico,valor}]}` → `bancoIa_`: uma chamada ao modelo (mesma `ANTHROPIC_KEY` da Fase A) com
  categoria + nome da contraparte por item; sem chave devolve `semChave`. Não grava nada (só sugestão para o app).

## Classificação automática das notas com IA (v290 — Fase A)

- **Ligar:** no editor do Apps Script → ⚙️ Configurações do projeto → **Propriedades do script** → adicionar
  `ANTHROPIC_KEY` com a chave da API da Anthropic (a mesma ideia do app da balança). A chave **nunca** vai para o
  código nem para o app. Sem a propriedade, `iaChave_()` devolve vazio e nada da IA roda (o app mostra "IA desligada").
- `nfeIaClassificar_(chave, forcar)`: lê o XML da nota (`nfeLerGs_` + `nfeItensGs_`), monta um resumo — fornecedor,
  itens com até 12 **candidatos** do PORTIFÓLIO parecidos pelo nome (`iaCandidatos_`), memória do DE-PARA NFE do
  fornecedor, máquinas (CUSTO OPERAÇÃO + MANUTENÇÃO MÁQUINAS), benfeitorias já usadas, se emitente/destinatário é
  produtor da fazenda — e chama `https://api.anthropic.com/v1/messages` (modelo `IA_MODELO`, temperatura 0) pedindo
  JSON: `tipo` (compra_insumo, venda, pecas, oficina, benfeitoria, servico, outra), `categoria`, `cultura`, `confianca`,
  `motivo` e, por item, `destino` (estoque, maquina, oficina, benfeitoria, ignorar), `produto` (só um dos candidatos),
  `fator`, `maquina`, `tipoGasto`, `confianca`. `iaSaneia_` descarta o que não existe (produto fora do portfólio,
  destino inválido, fator ≤ 0) e rebaixa a confiança de item de estoque sem produto e de venda sem cultura.
- Resultado gravado na **NFE RECEBIDAS**, colunas novas **IA** (JSON) e **IA EM**; `nfe_lista` devolve `ia` em cada
  nota e `iaOn`, `nfe` devolve `ia` junto do XML. Ação nova `nfe_ia` (`chave`, `forcar=1` para refazer; sem `forcar`
  usa o que já está gravado).
- `capturarNfe` classifica as notas **novas** logo depois da captura, enquanto sobrar tempo (`fimTempo()`); erros da
  IA vão para o log da captura e não travam a nota (ela aparece "ainda não classificada" e pode ser classificada pelo
  app).
- Custo: uma chamada curta por nota nova (texto, sem o XML inteiro). Se a API recusar (HTTP ≠ 200) o erro vem claro
  no app ("IA recusou (HTTP 429)…").

## Nota de venda pelo produto da fazenda (v288)

- `nfeLerGs_` devolve `entrada` (tpNF 0 ou todos os CFOP 1xxx/2xxx) e `producao` (todos os itens são soja, milho,
  feijão, laranja, sorgo, trigo, algodão, arroz ou girassol). Em `processarXmlNfe`, contranota de entrada com só
  produção, ou nota de CPF com só produção, vira **VENDA PRODUTOR** mesmo sem o produtor na CONFIG NFE.

## Produtor na lista de notas (v286)

- `nfeLista_` devolve também `produtor` (coluna PRODUTOR da NFE RECEBIDAS, só dígitos) para a lista de Compras.

## Apropriação: oficina e benfeitoria (v285)

- **MANUTENÇÃO MÁQUINAS** ganha a coluna **DESTINO** (`maquina` · `oficina` · `benfeitoria`); MÁQUINA guarda a
  máquina, "Oficina" ou o nome da benfeitoria. `manutGrava_` grava o `dest` de cada item (sem `dest` = `maquina`).
- **DE-PARA NFE**: DESTINO aceita os três valores; MÁQUINA/TIPO GASTO valem para qualquer um deles.
- O app manda `categoria` "Benfeitorias" ou "Manutenção" quando a nota é só de apropriações (`finTitulosDaNota_`).

## Balança (Pesagem v2): contratos de venda, cargas e NFAs (v279 — fase 6A)

- **CONFIG APP** → `PLANILHA PESAGEM` = link (ou id) da planilha do app Pesagem v2; `PESAGEM DEPARA` = JSON
  `{produto da balança: cultura do app}`. Sem link, `localizarPlanilhaPesagem_` procura (1× a cada 6 h) uma planilha
  recente com as abas *Pesagem* e *Contratos* e grava o link. Gravados por `__cadFin {tipo:'pesagem', itens:[{link, depara}]}`.
- `readPesagem` (chave `pesagem`, TTL 10 min, Administrativo e Planejamento): lê pelo **cabeçalho** as abas *Contratos*
  (id, emitente, CNPJ/nome do comprador, produto, unidade, preço, volume total/entregue/saldo em kg, safra, status,
  liberado), *Pesagem* (só tickets finalizados: data, contrato, placa, motorista, carga em kg) e *NFAs_Emitidas*
  (nº, ticket, sacas, kg, PDF e XML no Drive), ligando NFA ↔ ticket. **Só leitura**: nada é gravado na planilha da balança.
  A conta dona desta planilha precisa ter acesso à planilha da balança (se for outra conta, compartilhe).
- `capturarNfaPesagem_` roda dentro de `capturarNfe`: lê os XML apontados na coluna XML URL (até 25 por busca, cada
  arquivo uma vez — propriedade `NFA_PES_LIDAS`) e passa por `processarXmlNfe(txt, 'balança')`, que marca TIPO
  **VENDA PRODUTOR** mesmo que o emitente não esteja na CONFIG NFE.
- Aba **VENDAS** ganha CONTRATO e TICKET (`__nfeVenda {contrato, ticket}`).
- v280: `readPesagem` lê também a aba *Estoque* da balança (SAFRA · CULTURA · ENTRADAS_SC · SAIDAS_SC · SALDO_SC ·
  ULTIMA_ATUALIZACAO) → `pesagem.estoque`; a chave `pesagem` passa a ir também ao módulo Campo (card no Painel).

## Experimentos — áreas de referência dentro do talhão (v278)

- Aba nova **EXPERIMENTOS APP** (KEY|JSON|ATUALIZADO, igual à LIMITES APP): cada chave é um experimento
  `{id, talhao, nome, tipo, coords:[[lat,lng]…], ha, cor, obs, data, quem, del, _u}` marcado com o GPS do celular.
  Gravada por `__experimentos` (`writeMapApp`, merge por chave, o `_u` mais recente vence; remoção = `del`).
- Vai ao app na chave `experimentos_app` (Planejamento e Campo). Gravação liberada para Campo e Planejamento.
- Só referência: não mexe em PORTIFÓLIO, estoque nem demanda.

## Venda de grãos do produtor (v277 — fase 5)

- `nfeLerGs_` lê também `tpNF` e o nome do destinatário. Em `processarXmlNfe`, nota emitida por um produtor da
  `CONFIG NFE`, ou contranota de entrada (`tpNF` 0) com o produtor como destinatário, recebe TIPO
  **VENDA PRODUTOR** (comprador em FORNECEDOR / CNPJ EMITENTE, produtor em PRODUTOR) e não cai em IGNORADA.
- Aba nova **VENDAS** (ID · CHAVE · Nº · DATA · COMPRADOR · CNPJ · PRODUTOR · PRODUTO · CULTURA APP · SAFRA · QTD KG ·
  SACAS 60 · PREÇO/SC · VALOR · OBS · ATUALIZADO), gravada por `__nfeVenda` (`nfeVenda_` → `vendasGrava_`, regrava
  pela CHAVE). Vai ao app na chave `vendas` (Administrativo, Planejamento e Campo).
- `__nfeVenda` também muda o STATUS para **VENDA**, gera os títulos **A RECEBER** (`finTitulosDaNota_` com o novo
  parâmetro `tipoTit`, categoria "Venda de grãos") e grava as **compensações de adiantamento**: baixas na conta
  999 com as colunas novas **COMPENSAÇÃO** (S) e **REF** (título do adiantamento) na aba BAIXAS, aplicadas às
  parcelas da venda em ordem de vencimento. `desfazer:true` volta a nota para A CLASSIFICAR, apaga as linhas da
  VENDAS e cancela os títulos em aberto.
- Permissão: `__nfeVenda` só ADMIN; invalida o pacote NF-e + `vendas`.

## Peças e serviços por máquina (v276)

- Aba **MANUTENÇÃO MÁQUINAS** (ID · CHAVE · Nº · DATA · FORNECEDOR · CNPJ · MÁQUINA · TIPO · ITEM · QTD · UN · VALOR ·
  PRODUTOR · OBS · ATUALIZADO): gravada dentro de `nfeClassifica_` a partir dos itens com `dest:'maquina'`
  (`manutGrava_`, regrava a nota pela CHAVE; nota IGNORADA apaga). Vai ao app na chave `manutencao`
  (Administrativo e Planejamento).
- **DE-PARA NFE** ganha DESTINO (`estoque`/`maquina`) · MÁQUINA · TIPO GASTO; **NFE ITENS** ganha MÁQUINA.
- O título da nota (`finTitulosDaNota_`) recebe a `categoria` enviada pelo app ("Manutenção" quando todos os
  itens são peça/serviço).

## Financeiro: Livro Caixa (v275 — fase 4)

- Colunas novas pelo cabeçalho: **PRODUTORES** (ENDEREÇO · NÚMERO · COMPLEMENTO · BAIRRO · UF · COD MUNICÍPIO · CEP ·
  TELEFONE · E-MAIL · FORMA APURAÇÃO), **IMÓVEIS RURAIS** (CAEPF · INSCRIÇÃO ESTADUAL · ENDEREÇO · NÚMERO ·
  COMPLEMENTO · BAIRRO · COD MUNICÍPIO · CEP), **CONTAS BANCÁRIAS** (PAÍS · NÚMERO BANCO).
- Aba nova **CONTRAPARTES** (ID · IMÓVEL · TIPO · CPF/CNPJ · NOME · PARTICIPAÇÃO %), gravada por
  `__cadFin {tipo:'contraparte'}`.
- Contador em **CONFIG APP** (CONTADOR NOME · CONTADOR CPF-CNPJ · CONTADOR CRC · CONTADOR E-MAIL · CONTADOR
  TELEFONE), gravado por `__cadFin {tipo:'contador'}`; carimbo `LCDPR GERADO <CPF> <ano>` por
  `__cadFin {tipo:'lcdpr', itens:[{cpf, ano, quem}]}`. Tudo volta ao app na chave `financeiro`
  (`contrapartes`, `contador`, `lcdprGerado`).
- O arquivo é montado no navegador (`docs/LCDPR.md`); a planilha não gera texto.

## Financeiro: baixas na conta do produtor (v274 — fase 3)

- Aba **BAIXAS** (ID · TÍTULO · PRODUTOR · CONTA · DATA · VALOR PAGO · JUROS · DESCONTO · COMPROVANTE · OBS · QUEM ·
  ATUALIZADO): cada pagamento ou recebimento. Vai ao app dentro da chave `financeiro` (`baixas`).
- `__baixa {baixas:[{id, titulo, conta, data, valorPago, juros, desconto, comprovante, obs, del}]}` →
  `baixaGrava_`: grava/edita/exclui (idempotente pelo ID, `b:…`) e **recalcula o título** (`finRecalcTitulos_`):
  abatido = valor pago − juros + desconto; STATUS = ABERTO (sem baixa) / PARCIAL / PAGO; DATA PGTO = última baixa.
- `__finArquivo {nome, mime, b64}` → `finArquivo_`: comprovante (JPEG ou PDF) na pasta **Financeiro/Comprovantes**
  ao lado da planilha; devolve `arquivo.url`. Fora da trava de gravação (só Drive), como as fotos.
- **CONTAS BANCÁRIAS** ganha SALDO INICIAL e DATA SALDO (o extrato do app parte daí).

## Financeiro: cadastros e títulos (v273 — fase 2)

Abas por cabeçalho, criadas quando faltam (`sheetCols_`): **PRODUTORES** (CPF · NOME · E-MAIL CONTADOR · IMÓVEL
PADRÃO · ATIVO), **IMÓVEIS RURAIS** (CÓDIGO · NOME · CAD ITR · MUNICÍPIO · UF · EXPLORAÇÃO · PRODUTOR ·
PARTICIPAÇÃO % · FAZENDA APP · ATIVO), **CONTAS BANCÁRIAS** (CÓDIGO · PRODUTOR · BANCO · AGÊNCIA · CONTA · TIPO ·
ATIVA) e **TÍTULOS** (ID · TIPO · PRODUTOR · PARTICIPANTE · PARTICIPANTE NOME · DOC TIPO · DOC Nº · CHAVE · PARCELA ·
EMISSÃO · VENCIMENTO · VALOR · FORMA PGTO · CATEGORIA · IMÓVEL · STATUS · DATA PGTO · ORIGEM · OBS · ATUALIZADO · QUEM).

- O app recebe tudo na chave `financeiro` do pacote (só módulo Administrativo; `readFinanceiro`).
- `__titulo {titulos:[{id, …, del}]}` cria, edita, marca pago ou exclui títulos (`tituloGrava_`, idempotente pelo
  ID; manuais têm ID `m:…`). `__cadFin {tipo:'produtor'|'imovel'|'conta', itens:[…]}` grava cadastros
  (`cadFinGrava_`, só ADMIN quando há login).
- `finTitulosDaNota_(chave, dups, pag)` roda dentro de `nfeClassifica_` (RECEBIDA, EM TRÂNSITO ou A ENTREGAR):
  relê o XML do Drive (`finDupsGs_`: `cobr/dup` e `pag/detPag`), usa as parcelas do app como reserva, regrava os
  títulos ABERTOS da nota e preserva os PAGOS/CANCELADOS. Sem parcelas: 1 título com vencimento = emissão e OBS
  "confirmar". `finCancelaTitulos_` roda no cancelamento (evento 110111) e na nota IGNORADA.
- `nfeConfigLer_` soma os CPFs ativos da aba PRODUTORES à lista PRODUTOR da CONFIG NFE.

## Valor no razão e custo inicial (v272 — fase 1 do Financeiro)

- **MOVIMENTAÇÃO ESTOQUE** ganha as colunas **VALOR UNIT** e **VALOR TOTAL** (criadas no fim da aba se
  faltarem, localizadas pelo cabeçalho — `movSheet_`/`movLayout_`). Na **ENTRADA** vai o preço pago do item
  (custo real da NF-e ou o preço digitado na compra); na **SAÍDA**, o custo médio que o app calculou para o dia
  da aplicação (campo `custo` de cada item do `__saida`). Linhas antigas ficam sem valor; o app não depende delas
  (calcula tudo a partir de COMPRAS APP, REALIZADO APP e recomendações).
- **PORTIFÓLIO** ganha a coluna **CUSTO INICIAL** (R$ por unidade do estoque inicial da safra), criada pelo
  cabeçalho da linha 3 como a EM PEDIDO (`custoIniColOf`). O app lê (`custoIni` em cada produto) e grava pela
  edição `custoIni` (perfis Administrativo e Planejamento). A publicação da planilha pelo módulo Preços preserva a
  coluna.
- Nada muda nos payloads existentes: `__entrada`/`__entradas` já levavam `preco` por item.

## Permissões do Apps Script (v270)
- O Web App roda como a dona. Quando o Code.gs passa a usar um serviço novo (internet para baixar a bula/FISPQ pelo
  link e ler a NF-e, Gmail, Drive, gatilhos), o app pode responder **"Você não tem permissão para chamar
  UrlFetchApp.fetch. Permissões necessárias: …script.external_request"**. Não é erro do código: o Google só pede a
  permissão nova quando alguém roda uma função no editor.
- Solução: Extensões → Apps Script → escolha **`autorizarPermissoes`** no menu de funções → ▶ Executar → aceite tudo.
  A função só toca em cada serviço (planilha, Drive, internet, Gmail, gatilhos) para o Google pedir as permissões de
  uma vez. Depois o app funciona sem precisar de Nova versão.

## Chuva da estação: planilha do Monitor de Irrigação (v262)
- `CONFIG APP` → `PLANILHA IRRIGACAO` = link (ou id) da planilha do app Monitor de Irrigação. Com ela, o puxar inclui a
  chave `chuva_est` (`readChuvaEstacao`, cache 1 h): aba **CLIMA** (Data, Chuva (mm), Estimado, Fazenda, Tmax, Tmin,
  Leituras) e aba **CLIMA INMET** (Data, Chuva (mm), Fazenda, Horas medidas, Estação). Só leitura.
- Sem a linha na CONFIG APP, `localizarPlanilhaIrrigacao_` procura (até 1 vez a cada 6 h, entre as planilhas mexidas nos
  últimos 15 dias, no máximo 60) uma planilha com as abas CLIMA, FAZENDAS e LEITURAS e grava o link na CONFIG APP
  (`configAppGravar_`). Não achando, `chuva_est` vem vazio e o app mostra como configurar.

## Arquivos do Drive para o app (v254/v255)
- `doGet?acao=drive_lista&tipo=…` e `doGet?acao=drive_arquivo&tipo=…&id=…` (`driveLista_` / `driveArquivo_`).
  `tipo=contornos` (padrão): pasta **Contornos** ao lado da planilha (`contornosPasta_`; ou `CONFIG APP → PASTA CONTORNOS`),
  KML/KMZ/GeoJSON/ZIP/Shapefile, até 20 MB. `tipo=nfe`: a pasta NFe da `CONFIG NFE → PASTA NFE` (ou `NFe` na raiz),
  só `.xml`, até 5 MB, mais novos primeiro.
- Os dois listam as subpastas diretas e só entregam arquivo que esteja dentro da pasta (ou de uma subpasta).
- Permissão: contornos = sessão com módulo Campo/Adm, token da NF-e ou login não exigido; nfe = token da NF-e ou
  sessão de administrador (igual às outras ações da NF-e).

## Contornos dos talhões pelo Drive (v254)
- `doGet?acao=drive_lista` lista os arquivos (KML, KMZ, GeoJSON, JSON, ZIP, SHP, DBF, PRJ, CPG) da pasta **Contornos**,
  criada ao lado da planilha na primeira chamada (`contornosPasta_`), e das subpastas diretas. Para usar outra pasta,
  coloque o id dela em `CONFIG APP` → `PASTA CONTORNOS`.
- `doGet?acao=drive_arquivo&id=…` devolve `{nome, b64}` (até 20 MB); só aceita arquivo que esteja dentro da pasta
  Contornos (ou de uma subpasta), para a planilha não virar porta de saída do Drive inteiro.
- Permissão: sessão com módulo Campo ou Adm, token da NF-e, ou login não exigido. O app (Mapa → ☁️ Drive) baixa e lê
  os arquivos como se tivessem sido escolhidos no aparelho.

## CONFIG APP (opcional): Copernicus/NDVI para todos os aparelhos (v227)
- Aba **CONFIG APP** no formato chave | valor (coluna A | B), igual à do Monitor de Irrigação. Chaves lidas hoje:
  **COPERNICUS INSTANCE ID** (ID da configuração do Sentinel Hub no dataspace.copernicus.eu — pode ser o mesmo do
  Monitor) e **COPERNICUS CAMADA NDVI** (padrão `VEGETATION_INDEX`; as de NDMI/infravermelho/cor natural também são
  lidas para uso futuro). Aspas, tabulação e espaços na célula são descartados (`readConfigApp`).
- Vai no puxar como **`config_app`** (`{copernicus:{instancia, camadas}}`), chave própria do cache com TTL de 6 h
  (`APP_TTL_`), nos módulos Campo e Planejamento. O app usa esse ID quando não há um colado no aparelho
  (⚙️ Configurar NDVI). Sem a aba, `instancia` vem vazia e nada muda.
- O "talhão em foco" do NDVI calcula as estatísticas no próprio aparelho (WFS + imagem crua do Copernicus); a
  planilha não participa (o `?acao=fis` da v228 foi retirado na v230: o Copernicus Data Space não tem o FIS).

## Tarefas/Equipe com merge por registro e hora do servidor (v216)
- **`__tarefas`** com `merge:1`: `{funcionarios, tarefas, excl:{f:{id:_u}, t:{id:_u}}}`. As abas **EQUIPE APP**
  (ID · NOME · FUNCAO · ATUALIZADO · DEL) e **TAREFAS APP** (… · OPKEY · ATUALIZADO · DEL) guardam `_u` e a lápide
  (`DEL = X`). `writeTarefasApp` mescla por id: o registro com `_u` maior vence; exclusão com `_u` maior vira
  lápide. Sem `merge` (app antigo) continua substituindo as listas, como antes. `readTarefasApp` devolve `_u` e
  `del` (o app ignora/aplica as lápides).
- O puxar traz **`_srv.now`** (hora do servidor): o app alinha o relógio do celular nos carimbos `_u`.

## Sincronização mais rápida: cache por aba, `__lote` e checagem leve (v211)
- **Cache por aba.** A parte APP do pacote (`retornos`, `movimentacao`, `realizado_app`, `ocorrencias_app`, `bulas_app`,
  `misturas_app`… — lista `APP_TODAS_`) fica no CacheService **uma chave por aba**, cada uma com a sua geração.
  Uma gravação só invalida as chaves que ela muda (`APP_INVALIDA_`: `__mistura` → `misturas_app`; NF-e → resumo,
  estados, movimentação, compras e de-para; login/fotos/link curto → nada). O próximo puxar relê **só essas abas**
  (`readAppKeys_`), não as 17. Edição na BASE (dose, estoque…) continua apagando tudo. O `_srv.app` do puxar
  lista as abas relidas (aparece no Log detalhado do app).
- **`__lote`**: `{__lote:[{__ocorrencia:…},{__mistura:…},{__realizado:…}]}` grava cada item na ordem, com as
  mesmas regras de permissão, e responde `itens:[{ok,fail,msgs}…]` (um por item) + `ok/fail` do conjunto. Até 40 itens.
- **Checagem leve**: `?h=1` responde `{hash:'', frio:1}` na hora quando alguma parte do cache está vencida ou
  invalidada, em vez de ler a planilha para calcular o hash; o app então faz o puxar completo direto.
- O puxar informa `cap:{lote:1, cacheAba:1}`; o app só manda `__lote` quando vê isso (Code.gs antigo: um pedido por tipo).

## Misturas e eficácia (aba `MISTURAS APP`)
- **`__mistura`** (Campo e Planejamento): toda recomendação de **aplicação aprovada** vira um registro (TS e plantio
  não entram), formato KEY|JSON|ATUALIZADO + colunas **DATA · TALHÃO · CULTURA · ESTÁDIO · ALVO · PRODUTOS (DOSE/HA) ·
  CALDA (L/ha) · CONDIÇÕES · MÁQUINA · OPERADOR · EFICÁCIA · AVALIADA EM · DIAS APÓS · OBS. AVALIAÇÃO · FOTOS ·
  QUEM AVALIOU · REGISTRO**. A avaliação (Eficaz / Parcial / Não eficaz) vai no JSON (`aval`) e nas colunas; as
  fotos da avaliação usam o `__campoFoto` (pasta "Fotos do Campo"). Volta como **`misturas_app`**.

## Chave da NF-e como texto nas abas KEY|JSON (conserto)
- Uma chave de 44 dígitos gravada numa célula sem formato de texto vira **número** (3,1E+43) e perde os
  dígitos: na **COMPRAS APP** isso criava um registro "fantasma" em cada aparelho e fazia o app reenviar a
  compra a cada puxar. Agora `readMapApp` usa o **id de dentro do JSON** quando a KEY está estragada, e toda
  gravação (`writeMapApp`, `writeMapAppLeg_`, REALIZADO APP) formata a coluna A como **texto** (`@`) antes de
  escrever — a primeira gravação depois de atualizar o Code.gs conserta a aba.
- `__nfeClassifica` numa nota já RECEBIDA **substitui** os itens (NFE ITENS) e a data; a entrada no razão vai
  pelo `__entrada` normal (id = chave → `movDeleteBySource` antes de regravar).

## Configurar (uma vez)
1. Abra a sua planilha (a fonte da verdade) no Google Sheets.
2. **Extensões → Apps Script**.
3. Apague o conteúdo padrão, cole todo o `Code.gs` desta pasta e **Salvar**.
4. **Implantar → Nova implantação** → engrenagem → **App da Web**.
   - *Executar como:* **Eu (você)**
   - *Quem pode acessar:* **Qualquer pessoa**
5. **Implantar**, autorize o acesso, e copie a **URL do app da Web**
   (termina em `/exec`).
6. No app, abra **Sincronizar**, cole a URL, **Salvar URL** e clique em
   **Puxar da planilha**.

> A cada vez que você **alterar o código** do Apps Script, crie uma nova versão
> em **Implantar → Gerenciar implantações → editar → Nova versão**.

## Como funciona (técnico)
- `doGet` lê as abas `PORTIFÓLIO`, `ÁREA PLANTIO`, `TL01…TL19`,
  `CUSTO OPERAÇÃO` e `DRE ORÇADA` e devolve o mesmo JSON que o app usa.
- `doPost` recebe uma lista de edições e grava:
  - `dose` → aba do talhão, coluna **I** (dose/ha) da operação/insumo
  - `estoque` → `PORTIFÓLIO` coluna **T**
  - `pedido` → `PORTIFÓLIO` coluna **EM PEDIDO** (achada pelo cabeçalho; criada em W se faltar)
  - `preco` → `PORTIFÓLIO` coluna **S**
  - `area` / `produtividade` → `ÁREA PLANTIO` colunas **E** / **D**
  - `empreendimento` / `emp_safrinha` / `prod_safrinha` → `ÁREA PLANTIO`
    colunas **C** / **H** / **I** (a aba do talhão B3 já referencia C por fórmula)
  - `itemprod` (troca de produto) → aba do talhão: acha a linha pelo produto
    antigo (`itemRowByName`) e grava **classe (B)** e **produto novo (C)**
  - `additem` (insumo novo) → aba do talhão: **classe (B)**, **produto (C)** e
    **dose (I)** na primeira linha vazia do bloco da operação (`emptyItemRow`).
  - `delitem` (insumo removido) → limpa **B/C/I** da linha do insumo naquele
    bloco da operação (`itemRowByName`); as demais colunas (fórmulas) se ajustam.
- **Compras registradas (entre aparelhos)** — `{__entrada:{id, fornecedor, data, nf, obs, itens, nfe, ts, _u}}`
  grava a ENTRADA na `MOVIMENTAÇÃO ESTOQUE` (etiqueta `[#id]`, reenviar não duplica) **e** o registro
  inteiro na aba **`COMPRAS APP`** (KEY|JSON|ATUALIZADO, criada se faltar; mais novo `_u` vence).
  `{__entradas:[…]}` = várias compras/exclusões numa requisição só (o app usa este; responde
  `ids` confirmados). `{__entrada:{id, del:true, itens:[], _u}}` = compra excluída: apaga as linhas `[#id]` do razão e
  deixa uma "lápide" `{id, del:true}` para os outros aparelhos apagarem também. O `doGet` devolve
  a aba em `compras_app`; o app junta com a lista local ao puxar.
- **NF-e (fase 1)** — ver `docs/NFE_RECEBIMENTO.md`:
  - `{__entrada:{id:<chave de 44 dígitos>, …}}` → a nota importada do XML vira uma
    ENTRADA comum na `MOVIMENTAÇÃO ESTOQUE`, com ORIGEM `NF-e 1234/1 · Fornecedor [#chave]`
    (reenviar não duplica; o `doGet` devolve em `movimentacao.nfe` as chaves que já
    deram entrada, e o app bloqueia importar a mesma nota de novo).
  - `{__nfeDepara:{itens:[{cnpj, cprod, xprod, produto, fator, ignorar, custo, por}]}}`
    → aba **`DE-PARA NFE`** (criada se faltar; colunas achadas pelo cabeçalho),
    uma linha por CNPJ do emitente + código do produto na nota. O `doGet` devolve
    em `depara_nfe`. Assim a 2ª nota do mesmo fornecedor já vem "automática".
- **NF-e (fase 2)** — captura automática. Rode **`setupNfe()` uma vez** pelo editor
  (autoriza Gmail e Drive; cria pastas `NFe/…`, abas `CONFIG NFE`, `NFE RECEBIDAS`,
  `NFE ITENS`, o token e o gatilho de 15 min `capturarNfe`). Depois preencha os
  CPF/CNPJ dos produtores na `CONFIG NFE` e cole o TOKEN no app (Sincronizar).
  - `capturarNfe()` lê o Gmail (`has:attachment (filename:xml OR filename:zip) newer_than:7d -label:NFE-OK`)
    e a pasta `NFe/Entrada`; `processarXmlNfe()` valida, evita duplicar pela chave,
    salva em `NFe/XML/AAAA-MM/` e grava a `NFE RECEBIDAS` (status A CLASSIFICAR).
  - `doGet ?acao=nfe_lista&status=…&token=…` e `?acao=nfe&chave=…&token=…`;
  - **E-mail desligado:** a captura lê só a pasta `NFe/Entrada` do Drive. Para voltar a ler o Gmail,
    `CONFIG NFE` → linha `LER E-MAIL` = `SIM`;
  - `doGet ?acao=capturar&token=…` → roda `capturarNfe` na hora (botão **Atualizar** do app, limite ~25 s).
    A captura pega a trava da planilha **por arquivo** (não pela busca inteira), então as gravações do app
    passam no meio; tem limite de tempo (gatilho ~4 min) e o que faltar fica para a próxima (`captura.parcial`);
    só roda uma captura por vez (propriedade `NFE_CAPTURANDO`, vale 6 min).
    Cada e-mail/arquivo é tratado à parte: um com erro não trava os outros (fica na Entrada e é
    tentado de novo). O resumo da última busca (hora, lidas, novas, repetidas, rejeitadas com o
    motivo, erros) fica na propriedade do script `NFE_CAPTURA` e vai em `nfe_lista.captura`;
    os últimos 30 arquivos lidos (nova/repetida/ignorada/rejeitada + motivo) ficam em
    `NFE_CAPTURA_HIST` → `nfe_lista.historico` (e `nfe_lista.ignoradas` = chaves IGNORADA);
  - `{__nfeReabrir:{chave}, token}` → nota IGNORADA volta para A CLASSIFICAR ("Classificar mesmo assim");
  - `{__nfeProdutor:{doc}, token}` → nova linha PRODUTOR na CONFIG NFE ("Cadastrar como produtor") e as
    notas IGNORADAS desse destinatário voltam para A CLASSIFICAR (a captura também faz isso a cada busca);
  - CONFIG NFE: CPF/CNPJ na linha logo abaixo de um PRODUTOR, com a coluna A vazia, também conta como produtor;
  - linha nova nas abas da NF-e = `_novaLinha_` (última linha + 1). **Não** usar `appendRow` de linha vazia +
    `getLastRow`: no Google a linha vazia não conta e a gravação caía por cima da última linha (ou do cabeçalho).
    Aba com o cabeçalho estragado por isso vira "… (COM ERRO dd/mm)" e é refeita (`nfeRepararAbas_`; a
    NFE RECEBIDAS é reconstruída relendo os XML de NFe/XML);
  - chave, CPF/CNPJ e códigos são gravados sempre como **texto** (`_setCells_`); linhas antigas em que a
    chave virou número são consertadas pelo XML guardado (`nfeRepararChaves_`, roda em toda busca);
    `doPost {token, __nfeClassifica:{chave, status, itens[], obs}}` e `{token, __nfeUpload:{xml}}`.
- **NF-e (fase 3)** — entrega futura: `__nfeClassifica` aceita `status` EM TRÂNSITO / A ENTREGAR /
  RECEBIDA / IGNORADA e `ref` (contrato da remessa). `nfeContratos_()` calcula faturado × entregue ×
  saldo; `?acao=contratos&token=…`; `readData` leva `nfe_estados` (a entregar, em trânsito,
  pendências e avariado por produto) para a conta do "a comprar".
- **NF-e (fase 4)** — recebimento: `?acao=nfe_chave&chave=…&token=…` (status + itens da nota);
  `{token, __recebimento:{chave, data, por, itens:[{n, qtdRecebida}], semXml?}}` → RECEBIDA /
  RECEBIDA SEM XML (o XML casa sozinho quando chegar). Coluna nova `FOTO CANHOTO` na `NFE RECEBIDAS`.
- **NF-e (fase 5)** — divergências: `__recebimento.pendencias[]` → aba `PENDÊNCIAS RECEBIMENTO`;
  `?acao=pendencias&status=…`; `{token, __pendencia:{id, status, solucao, obs}}`;
  `{token, __nfeFoto:{nome, mime, b64}}` → pasta `NFe/Fotos` (devolve o link).
  `nfe_estados` passa a levar `pendencias` (abatem o "a comprar") e `avariado`.
- O POST usa `Content-Type: text/plain` para evitar *preflight* de CORS.

## Observações
- A sincronização funciona na **versão publicada (GitHub Pages)**. Na
  pré-visualização hospedada da Claude, o navegador bloqueia chamadas externas.
- Se a planilha tiver a coluna de preço vinda de `IMPORTRANGE`, enviar `preco`
  substitui a fórmula por um valor naquela célula.
- A estrutura das abas deve seguir a planilha padrão (mesmas colunas). Se você
  mudar o layout, ajuste os índices de coluna no `Code.gs`.

## Login (administrador × operador)
- Abas criadas sozinhas: **`USUÁRIOS APP`** (NOME · LOGIN · PERFIL ADMIN/OPERADOR · MÓDULOS · TELAS ·
  PIN NOVO · PIN · ATIVO · VERSÃO · ÚLTIMO ACESSO) e **`CONFIG APP`** (linha `EXIGIR LOGIN` = SIM/NÃO).
- **1º administrador:** digite na `USUÁRIOS APP` uma linha com NOME, LOGIN, PERFIL = `ADMIN` e um
  `PIN NOVO` (4 a 6 números). No 1º login o PIN vira embaralhado (SHA-256 + sal do script) e some da
  planilha. Depois, usuários se gerenciam pelo app (tela 👥 Usuários).
- **Sessão:** `{__login:{login,pin}}` devolve uma chave assinada (HMAC, 30 dias) que o app manda em todo
  pedido como `?s=…`. Trocar PIN / desativar aumenta a VERSÃO → aparelhos daquela pessoa saem na hora.
  5 PINs errados bloqueiam o login por 10 min.
- **Filtro no servidor:** o `doGet` manda só os dados dos módulos liberados (`MOD_DADOS`) e zera preços
  e custos (R$) para quem não tem Planejamento, Preços ou Administrativo. O `doPost` recusa gravações
  fora da permissão (`GRAVA_MOD`, `EDIT_MOD`). ADMIN vê e grava tudo. `?acao=usuarios` e
  `{__usuarios:{salvar|excluir}}` só para ADMIN (sempre sobra 1 admin ativo); `{__trocarPin:{atual,novo}}`.
- **`EXIGIR LOGIN = NÃO`** (padrão): quem não entrou funciona como antes (vê tudo); quem entrou já é
  filtrado. **`SIM`**: sem sessão não recebe nem grava nada (menos `__retorno` do retorno.html).
- O login com Administrativo também vale no lugar do Token da NF-e. **Receber nota** é só do Administrativo (saiu do Campo).

### Planilha lenta (log com "página de erro do Google" / ~30 s)
- Só **uma leitura pesada por vez** (`currentJson` com `LockService.getDocumentLock`, separada da trava
  das gravações): pedidos simultâneos com o cache vazio esperam e usam o que o primeiro leu.
- As abas de talhão são lidas só até a **última linha usada** (`getLastRow`).
- O gatilho de 15 min (`capturarNfe`) só limpa o cache se algo mudou e **deixa a leitura pronta** no cache.
- Erro dentro do `doGet` volta como JSON `{ok:false, erro}` (antes: página HTML do Google) e o puxar
  traz `_srv:{ms, base, app}` (quanto a planilha levou e o que releu) — aparece no Log detalhado do app.
- **Talhão sem aba:** o `doGet` devolve `abas_faltando` (talhões da ÁREA PLANTIO sem aba com o mesmo nome).
  O app não reenvia edições desses talhões (antes: "aba não encontrada" em loop) e mostra em Sincronizar
  um aviso com o botão **Descartar**. Excluir um talhão pelo app **não apaga mais a aba**: ela é renomeada
  para "TL01 (excluído dd/mm hh:mm)" — para recuperar, renomeie de volta e recoloque a linha na ÁREA PLANTIO.
  Com Code.gs antigo (sem `abas_faltando`) o app deduz: talhão que veio sem plano no puxar = sem aba —
  inclusive quando **todos** estão sem aba. E, se o último envio falhou, o app continua puxando a planilha
  (antes: edição presa = o aparelho nunca mais puxava).
  Ao abrir, o app começa com a lista de talhões embutida (data.json); antes de enviar edições de campo ele
  agora **puxa a planilha primeiro** — assim não manda edição para talhão que a planilha nem tem mais.

## Link curto das recomendações (PDF / QR Code)

- `doPost {__recomLink:{id, d}}` grava a recomendação na aba **RECOM LINKS** (`ID | JSON | ATUALIZADO`;
  criada sozinha; regravar o mesmo id substitui a linha). Precisa de login com Campo ou Planejamento.
  Não limpa o cache (não muda o que o app puxa).
- `doGet ?acao=recom&id=<id>` devolve `{ok, d}` **sem login** (a página do operador, `retorno.html?s=…&r=<id>`,
  abre pelo QR Code/link do PDF). O id é aleatório; a baixa continua indo por `__retorno`.

## Revisão de segurança e confiabilidade (v180)

- **Um tipo de gravação por pedido:** `doPost` recusa pedidos com mais de uma chave `__…` (antes
  `{__retorno, __precos}` passava sem login e gravava os preços). `__login`/`__retorno` só são livres sozinhos.
- **Texto que vira fórmula:** todo texto de usuário gravado em célula passa por `T_()` (se começa com
  `= + - @`, vai com apóstrofo = texto puro). Vale para retornos, tarefas/equipe, razão de estoque,
  preços, link curto e textos de NF-e.
- **Regravar sem apagar antes:** `regrava_()` escreve as linhas novas e só depois limpa o que sobrou
  (REALIZADO APP, mapas KEY|JSON, TAREFAS/EQUIPE, PREÇOS APP, PREÇOS). Antes, um erro no meio deixava a aba vazia.
- **Cache sem foto velha:** cada limpeza troca a "geração" (`gb_`/`ga_`); uma leitura que começou antes de
  uma gravação não vai para o cache. Login/troca de PIN/pedido recusado não limpam o cache.
- **RETORNOS APP:** gravado numa escrita só, com a coluna **LINHA** (produto repetido em 2 linhas da recomendação).

## Planilha mais rápida (revisão C)

Chamadas à planilha medidas no simulador (cada uma custa ~50–300 ms no Google):
- **Classificar NF-e de 30 itens + de-para: 1.711 → 49.** Itens, recebimento sem XML e pendências gravados
  numa escrita só (`_appendRowsByHeader_`: chave/CNPJ/códigos como texto); linhas apagadas em blocos
  (`_delLinhas_`); de-para atualizado em memória e gravado de uma vez; QTD RECEBIDA numa escrita da coluna.
- **Montar a parte APP: 39 → 27** — cada aba de NF-e lida uma vez por montagem (`_LER_MEMO_`).
- Abas de talhão: lista de abas pega 1x (antes uma busca por talhão).
- Consertos de NF-e (chaves/ignoradas) na leitura: no máximo 1x a cada 10 min (o gatilho de 15 min já conserta).
- Saída de estoque numa escrita; link curto lê só a coluna dos ids.
- Cache em pedaços de 45 mil letras (limite é em bytes); falha aparece no Log detalhado do app.
- **PORTIFÓLIO:** leitura até a linha 433 (a mesma da gravação — produtos das linhas 416–433 não voltavam);
  sem cabeçalho "EM PEDIDO" cria coluna nova (antes usava W = SALDO e sobrescrevia a fórmula);
  produto novo (addprod) ganha as fórmulas de VALOR (S), CONSUMO (V) e SALDO (W).

## Nota sem status na planilha (v447)

Caso real: BASF 2364 e Syngenta 181826 estavam na NFE RECEBIDAS com chave, XML (FILE ID) e OBS "cancelamento recebido
antes da nota", mas **STATUS em branco**. O `processarXmlNfe` tratava qualquer linha já existente sem FILE ID como
"cancelamento chegou antes" e não gravava STATUS; a nota ficava invisível no app (nenhuma lista filtra status vazio) e
cada cópia seguinte do XML caía como "repetida (—)".

- `processarXmlNfe`: só mantém o status quando a linha existente está **CANCELADA**; linha sem status (ou com outro
  status sem XML) recebe o status normal (A CLASSIFICAR / IGNORADA) e OBS "linha já existia como … sem XML".
- `nfeConsertaStatusVazio_()`: linha com chave de 44 dígitos, FILE ID e STATUS vazio → IGNORADA (destinatário fora da
  lista PRODUTOR, ou nota de saída do produtor) ou A CLASSIFICAR, com OBS "status recuperado (estava em branco) —
  conferir · antes: …". Roda no `_nfeConsertoLeve_` (ao abrir a lista) e no início de toda captura.
- Carimbo `CODE_GS_VERSAO = '2026.12.02-f'`.

## Correções da v444 (v445)

- `processarXmlNfe`: quando o **emitente é produtor da fazenda** e o destinatário está fora da lista (nota de saída:
  devolução, remessa, transferência), a nota continua IGNORADA, mas com OBS "nota de saída emitida pelo produtor para …
  (tipo) — não é compra, nada entra" e sem `dest` no histórico (não aparece botão "cadastrar o comprador").
- `nfeLista_.fora` e `nfePastaSaude_.fora` ignoram linhas cujo CNPJ EMITENTE está na lista PRODUTOR (linhas antigas).
- `nfeEntradaSaude_()` → `{fila, presos, filaMin, total, id}`; vai em `nfe_lista.entrada` (chips do painel) e no
  `nfe_resumo.pasta` (sino). Carimbo `CODE_GS_VERSAO = '2026.12.02-e'`.

## Notas que ficam de fora (v444)

- `_nfeHistJunta_(hist, novos)`: ao gravar o histórico de leitura (captura, varredura, "ler agora"), uma leitura
  `duplicada` de uma chave que já está no histórico **não entra de novo**: soma `vezes` e atualiza `ultima` no registro
  existente (ignorada/nova/casada/duplicada) e o traz para o topo. Antes, uma automação que recopiava o mesmo XML a cada
  hora enchia os 30 registros com "repetida" e sumia com o "ignorada" que trazia o CPF para cadastrar.
- `nfeLista_` devolve `fora:[{dest, n, valor, notas:[até 4 "FORNECEDOR nº X"]}]` — notas IGNORADA cuja OBS contém "fora
  da lista", agrupadas pelo CPF/CNPJ do destinatário.
- `nfePastaSaude_` (vai em `nfe_resumo.pasta`) ganha `fila` (arquivos .xml/.zip/.pdf na NFe/Entrada que nunca foram
  lidos), `filaMin` (idade do mais antigo), `presos` (lidos, em `NFE_ARQ_FEITOS`, mas ainda na Entrada: arquivo de outra
  conta que a planilha não consegue tirar), `fora` e `foraDocs` (ignoradas por destinatário fora da lista e quantos
  CPF/CNPJ distintos).
- `nfeDiag_`: arquivo da Entrada que está em `NFE_ARQ_FEITOS` vira situação `presa` (com a instrução de apagar à mão); a
  ignorada traz `dest` (CPF/CNPJ extraído da OBS ou do histórico) para o botão "Cadastrar produtor" do app.
- Carimbo `CODE_GS_VERSAO = '2026.12.02-d'`.

## Apropriação das peças das notas (v443)

- `manutGrava_` (chamada por `nfeClassifica_`): item com `rateio:[{maq,pct}]` vira **uma linha por parte** na
  MANUTENÇÃO MÁQUINAS (ID `CHAVE-nItem-k`, QTD e VALOR rateados pelos %, OBS "rateio 60%"); item destino `maquina`
  **sem máquina** entra com MÁQUINA vazia e OBS "a definir" (antes era descartado). `_manutRateio_` normaliza os % para
  100 (menos de 2 partes = sem rateio); `_manutMaqTxt_` monta "A 60% + B 40%" para a coluna MÁQUINA da NFE ITENS.
- Payload novo **`__manutAjuste`** (`manutAjuste_`; grupo da NF-e: token ou login; módulos admin/maquinas):
  `[{id, maquina, destino, tipo, rateio, lembrar}]`. Apaga a linha `id` e as partes `id-k`, regrava com a máquina (ou as
  partes do rateio, com a soma de QTD/VALOR preservada), OBS "apropriada no app" / "a definir", ATUALIZADO = agora;
  atualiza a coluna MÁQUINA do item na NFE ITENS e, com `lembrar`, a DE-PARA NFE (fornecedor + CPROD → destino,
  máquina ou `"A:60|B:40"`, tipo). `destino: oficina` sem nome vira "Oficina". Invalida `manutencao` e `depara_nfe`.
- IA (`nfeIaClassificar_`): `maquinas_da_fazenda` passa a ser `[{nome, detalhes}]`, com marca, modelo, ano e
  identificação do cadastro do app (MÁQUINAS APP); o prompt pede o `nome` exato e manda usar os detalhes para casar
  a descrição da peça com a máquina.
- Carimbo `CODE_GS_VERSAO = '2026.12.02-c'`.

## Pasta de XML sem buracos (v442)

Queixa: "não está aparecendo no app os XML das pastas, alguns ficam fora". Causas achadas no código e o conserto:

- **Subpasta antiga, arquivo novo.** `nfeLerPastasExtra_` só descia em subpastas criadas/alteradas nos últimos
  `PASTA EXTRA DIAS`; a data de uma pasta do Drive não muda quando um arquivo entra nela, então os XML de uma pasta
  de meses atrás nunca eram lidos. Agora desce em **todas** as subpastas (até 6 níveis); o prazo vale só para os arquivos.
- **Arquivo mais velho que o prazo / já marcado como lido.** Ação `?acao=nfe_varrer` (`nfeVarrer_(40000, reiniciar)`):
  lê as pastas extras **inteiras**, sem prazo e sem olhar `NFE_ARQ_FEITOS`, em rodadas de ≈40 s. O ponto onde parou
  fica na propriedade `NFE_VARRE` (`fila:[{id,d,arqs}]`, totais, `fim`); o app chama de novo até `fim`. Nota repetida
  cai como `duplicada` pela chave, então reler nunca duplica. PDF fica de fora da varredura (custa IA por DANFE).
  Origem gravada: `varredura`. Trava `NFE_CAPTURANDO` igual à captura (não roda junto com o gatilho).
- **Diagnóstico por arquivo** (`?acao=nfe_diag`, `nfeDiag_`): lista até 400 arquivos (os mais recentes) de Entrada,
  Rejeitados, Lidos e pastas extras com a situação: pela **chave de 44 dígitos no nome** → STATUS da NFE RECEBIDAS
  (e OBS quando ignorada/cancelada); senão pelo histórico de leitura (nome do arquivo → status e motivo); senão
  `lida` (está em `NFE_ARQ_FEITOS`), `rejeitada` (está na pasta Rejeitados), `fora do prazo` (pasta extra, mais
  velho que o prazo), `na fila` (Entrada) ou `não lida`. Devolve também `pastas` (contagem por pasta), `gatilho`,
  `varre`, `captura` e `produtores` (lista PRODUTOR da CONFIG NFE, para o app explicar as ignoradas).
- **Reler um rejeitado** (`?acao=nfe_reler&id=`, `nfeRelerArquivo_`): move o arquivo de NFe/Rejeitados (ou Lidos,
  ou já na Entrada) para a NFe/Entrada e tira o id de `NFE_ARQ_FEITOS`; arquivo fora dessas pastas é recusado.
  **Ler um arquivo agora** (`?acao=nfe_ler&id=`, `nfeLerArquivo_`): lê sem mover, marca como lido e entra no histórico.
- **Gatilho** (`?acao=nfe_gatilho`, `nfeGatilhoRecriar_`): apaga os gatilhos `capturarNfe` que existirem e cria um
  novo a cada 15 min. `nfeGatilhoOk_()` vai em `nfe_lista`, `nfe_diag` e em `nfe_resumo.pasta`
  (`nfePastaSaude_`: rejeitados/erros/parcial da última busca, minutos desde ela, gatilho, varredura em andamento) —
  o sino do app usa isso sem precisar abrir Notas.
- Todas as ações novas exigem o token da NF-e ou login com Administrativo (mesma regra das outras ações `nfe_*`).
- Carimbo `CODE_GS_VERSAO = '2026.12.02-b'` (o app espera o mesmo em `GS_ESPERADO`).

## Bloqueio dos lançamentos do Financeiro (v441)

Linha **`FINANCEIRO BLOQUEADO`** na CONFIG APP (SIM/NÃO). `finBloqueado_()` entra no pacote `config_app`
(`financeiro.bloqueado`) e, no `doPost`, faz a planilha recusar `__titulo`, `__baixa`, `__concilia`, `__fechamento`,
`__finArquivo` e `__bancoIa` com a mensagem "Lançamentos do Financeiro bloqueados". `__cadFin` continua aceito (é por
ele que o admin liga/desliga: tipo `financeiro`, item `{bloqueado:true|false}` → `configAppGravar_`). Títulos criados
pela classificação das notas (`__nfeClassifica`) não são afetados. Carimbo `CODE_GS_VERSAO` = `2026.12.02-a`.

## Safras e atividades (v438)

Aba nova **ATIVIDADES APP** (KEY|JSON, criada quando faltar), lida como `ativ_app` (módulos planejamento e admin) e
gravada pelo payload **`__atividades`** (mapa id → registro, merge por `_u`, `del` = apagado), pelo `writeMapApp`
como as demais. Registros: `safra:<nome>` {tipo:'safra', nome, ini, fim}, `ativ:<slug>` {tipo:'ativ', nome, grupo,
ativo}, `venda:<chave da NF-e>` {tipo:'venda', safra} (safra de origem do grão corrigida à mão). Entra em
`EDIT_ABA_KEYS_`, em `GRAVA_MOD` (planejamento, admin), na invalidação de cache e no grupo "Gestão e app" do
`organizarAbas` (e nas internas). Carimbo `CODE_GS_VERSAO` = `2026.11.30-a` (e `GS_ESPERADO` no app).

## Abas da planilha em grupos (v434)

Menu **🌱 Planejamento** na barra da planilha (gatilho `onOpen`; aparece ao abrir o arquivo depois de colar o
Code.gs — não depende de implantação nova):

- **Organizar abas (ordenar e colorir por grupo)** → `organizarAbas()`: ordena e colore as guias por grupo
  (`ABAS_GRUPOS_`): Base da safra (amarelo: ÁREA PLANTIO, PORTIFÓLIO, DRE ORÇADA, CUSTO OPERAÇÃO, PREÇOS), Talhões
  (amarelo claro: ids TL*/NV* da ÁREA PLANTIO), Notas e estoque (laranja), Financeiro (verde), Campo (azul),
  Máquinas (cinza), Gestão e app (roxo). **Nenhuma aba é renomeada** (o Code.gs e as fórmulas acham as abas pelo
  nome). Aba fora dos grupos fica depois, na ordem em que estava, sem mudar de cor.
- **Organizar abas e esconder as internas do app** → `organizarAbas(true)`: o mesmo, e esconde as abas KEY|JSON
  que só o app escreve (`ABAS_INTERNAS_`). O Code.gs continua lendo e gravando nelas normalmente.
- **Mostrar todas as abas** → `mostrarTodasAbas()`.
- **Desfazer organização (voltar como estava)** → `desfazerOrganizacaoAbas()`: antes da primeira mexida a ordem, a
  cor e o estado oculto de cada aba ficam guardados na propriedade `ABAS_ANTES`; desfazer restaura tudo e apaga a
  propriedade (a próxima organização guarda de novo).
- **Auditoria da planilha** → `auditarPlanilha()` (já existia).

Carimbo `CODE_GS_VERSAO` = `2026.11.29-c` (e `GS_ESPERADO` no app).

## Carimbo de versão do Code.gs (v431)

`CODE_GS_VERSAO` (ex.: `'2026.11.29-b'`) vai em toda resposta: `doPost` (`out.gs`), check leve `?h=1` (`gs`) e pacote
(`_srv.gs`). O app compara com `GS_ESPERADO` e avisa em Sincronizar quando a planilha roda código antigo. **Ao
publicar um Code.gs novo, suba o carimbo aqui e o `GS_ESPERADO` do `app.js` juntos.**

`assistenteIa_`: se a IA voltar sem texto, tenta de novo com o resumo enxuto (`_astCompacta_`); se ainda vier vazio, o
erro traz `stop_reason`, tipos de bloco e tokens das duas tentativas.

## Velocidade da planilha, fase 3 (v431)

- **Cache do pacote APP de 5 → 30 min** (`CACHE_TTL = 1800`). Gravações do app já invalidavam só as suas chaves;
  agora a edição à mão também: `onEdit` consulta `EDIT_ABA_KEYS_` (aba → chaves do cache) e limpa só o que depende
  dela (TÍTULOS → `financeiro`, ABASTECIMENTOS APP → `abast_app`…). Aba fora do mapa (talhões, PORTIFÓLIO, ÁREA
  PLANTIO, DRE, CUSTO OPERAÇÃO, USUÁRIOS) continua limpando tudo. `APP_TTL_`: NF-e e financeiro 15 min, balança 10 min.
- **`_setCells_` em bloco**: a linha é lida uma vez (`getValues` + `getFormulas`) e gravada com um `setValues`;
  colunas de texto recebem `@` por `setNumberFormats`; célula com fórmula fica com a fórmula. Antes eram 2 a 3
  chamadas por célula (conciliação de 100 títulos ≈ 2.600 chamadas). Usado por `_finUpsert_`, `finRecalcTitulos_`,
  `finCancelaTitulos_`, `processarXmlNfe`, `nfeIaClassificar_`…
- **`baseRapida_()`**: base (PORTIFÓLIO + abas de talhão) lida do cache `pb_` ou uma vez por execução. Usada em
  `nfeIaClassificar_`, `nfeAutoAprova_` (antes: `readBase_` duas vezes por nota, uma delas dentro da trava) e em
  `bioProdutos_` (antes: pacote inteiro via `currentJson` dentro da trava).
- **Gatilho da NF-e (15 min)**: `nfeReavaliarVendas_` guarda em `NFE_REAV_VISTOS` (Propriedades do script) a chave
  de cada nota reavaliada e não relê o XML por 24 h (antes relia os mesmos 15 arquivos do Drive toda rodada); o
  aquecimento do cache (`currentJson`) no fim só roda quando algo mudou.
- **`writeMapApp` (caminho completo)**: registro com JSON > 49 mil letras é recusado com aviso (antes estourava o
  lote inteiro); linha com JSON ilegível é preservada (antes sumia na regravação); registro apagado (`del`) há mais
  de 120 dias sai da aba (o pacote parava de crescer).
- `configAppMapa_` e `nfeConfig_` lidos uma vez por montagem do pacote (`_LER_MEMO_`).

## Correções da revisão, fase 1 (v429)

- `applyEditsBatch`: a edição `{type:'estoque', talhao}` (coluna ESTOQUE da ÁREA PLANTIO, v360) caía na regra do
  PORTIFÓLIO e falhava com "produto não encontrado"; agora só `estoque` **sem** talhão vai para o PORTIFÓLIO.
- `N()`: "1.500" (só pontos de milhar, sem vírgula) vale 1500, não 1,5.
- `_bulaIaSaneia_`: dose "0.5" lida pela IA valia 5 (tirava o ponto); agora usa `_numIa_`.
- `bulaIa_` grava o CATÁLOGO EXTRA com a trava (`tryLock` só no trecho que grava); `nfeIaClassificar_` reacha a
  linha da nota antes de gravar a sugestão da IA (outra rotina pode ter movido linhas enquanto a IA respondia).
- Roteador do `doPost`: payload objeto com `__tipo` desconhecido responde "tipo desconhecido" em vez de cair em
  `applyEditsBatch` e invalidar todos os caches; só array vira edição de campo.
- `cacheClear` limpa também `lg_nusu`; `NFE_KEYS_` inclui `abast_app` (nota de diesel mexe no tanque).

## Bens do patrimônio (v426)

Aba nova **BENS APP** (KEY|JSON, como os fechamentos de safra): cada registro é um bem
(`{id, nome, tipo:'terra'|'benfeitoria'|'graos'|'veiculo'|'outro'|'divida', valor, data, obs, quem, del, _u}`), cadastrado
em Resultados → Painel da safra → 🏛️ Bens. Entra no balanço patrimonial do app.

- `BENS_SHEET = 'BENS APP'`; leitura `bens_app` (`readMapApp`), nos pacotes **planejamento** e **admin** e em
  `APP_TODAS_`; criada junto com as outras abas KEY|JSON.
- `doPost`: payload `__bens` → `writeMapApp(BENS_SHEET, …)` (merge por `_u`; `del:true` = apagado).
  `GRAVA_MOD.__bens = ['planejamento','admin']`; `APP_INVALIDA_.__bens = ['bens_app']`.

## Assistente (v425)

O app manda a pergunta da usuária com um resumo em JSON dos números que ela pode ver, e a IA responde curto, só com
esses números, terminando com "Fonte: <tela>". Usa a mesma `ANTHROPIC_KEY`.

- `doPost`: payload `__assistenteIa: {pergunta, historico:[{q,a}], resumo}` → `assistenteIa_(p)` → `out.resposta`.
  O resumo vai no corpo da mensagem (até 80 KB); o histórico leva as 4 últimas trocas. Nada é gravado na planilha.
- `GRAVA_MOD.__assistenteIa` = todos os módulos; `APP_INVALIDA_.__assistenteIa = []`.
- Privacidade: o resumo contém valores, nomes de fornecedores/clientes e saldos; vai para a API da Anthropic como as
  outras funções de IA (misturas, voz). Não vai CPF/CNPJ nem dados bancários além do saldo das contas.

## Áudios do WhatsApp transcritos (v423)

O app manda os áudios exportados do WhatsApp (.opus/.ogg/.m4a) para o Apps Script transcrever e padronizar.

- **Configurar (uma vez):** criar uma chave no Google AI Studio (aistudio.google.com → "Get API key") e guardar em
  Apps Script → ⚙️ Configurações do projeto → **Propriedades do script** → `GEMINI_KEY`. Sem ela o app avisa
  "transcrição desligada". A chave nunca vai para o app nem para o repositório.
- `doPost`: payload `__vozAudio: {nome, mime, b64, maquinas:[{id, nome, grupo}]}` → `vozAudio_(p)`: chama o Gemini
  (`GEMINI_MODELO = 'gemini-2.5-flash'`, áudio inline em base64, até ~6 MB) e devolve `out.texto`; depois passa o texto
  por `vozIa_` (mesma IA da v421) e devolve `out.campos` quando houver `ANTHROPIC_KEY`. Nada é gravado na planilha.
- `GRAVA_MOD.__vozAudio = ['maquinas','campo','planejamento']`; `APP_INVALIDA_.__vozAudio = []`.
- Custo: o Gemini Flash cobra por segundo de áudio (centavos por áudio curto); o AI Studio tem faixa gratuita.

## Lançamento por voz com a IA (v421)

O app entende sozinho a maior parte das frases faladas na Frota ("abasteci o Magnum 340 com 180 litros, horímetro
3520"). Quando não consegue identificar a máquina ou o tipo (abastecimento × quebra), ele manda a frase para o
Apps Script completar com a IA — usa a mesma `ANTHROPIC_KEY` (Propriedades do script) das misturas.

- `doPost`: payload `__vozIa: {texto, maquinas:[{id, nome, grupo}]}` → `vozIa_(p)` chama o modelo (`IA_MODELO`) com
  a lista de máquinas e devolve `out.campos = {tipo, maq, hor, litros, comb, origem, valor, desc, confianca}`.
  O `maq` só pode ser um id da lista enviada; o que a IA não achar vem `null`. Sem chave ou com erro, `out.fail = 1`
  e o app segue só com a leitura local.
- `GRAVA_MOD.__vozIa = ['maquinas','campo','planejamento']` (operador de campo também pode usar);
  `APP_INVALIDA_.__vozIa = []` (não grava nada na planilha — a gravação de fato é o `__abastecimento`/`__osMaq` normal).

## Fechamentos de safra (v418)

Aba nova **FECHAMENTOS SAFRA** (KEY|JSON, como as transferências): cada registro é a foto dos números de uma safra
(`{id, nome, data, origem:'app'|'manual', quem, obs, area, prodSc, areaSc, receita, custo, lucro, porCult:[…], del, _u}`),
feita pelo app em Resultados → Painel da safra ("📸 Fechar safra") ou digitada à mão ("➕ Registrar safra anterior").

- `SAFRA_FECHO_SHEET = 'FECHAMENTOS SAFRA'`; leitura `safras_app` (`readMapApp`), nos pacotes **planejamento** e
  **admin** e em `APP_TODAS_`; criada/renomeada junto com as outras abas KEY|JSON.
- `doPost`: payload `__safraFecho` → `writeMapApp(SAFRA_FECHO_SHEET, …)` (merge por `_u`; `del:true` = apagado).
  `GRAVA_MOD.__safraFecho = ['planejamento','admin']`; `APP_INVALIDA_.__safraFecho = ['safras_app']`.

## Publicar preços religa a fórmula VALOR (v406)

Problema real: produto incluído à mão no PORTIFÓLIO com o preço **digitado** na coluna VALOR (S). Como a célula não
tinha a fórmula de busca na aba PREÇOS, "Publicar preços" nunca mudava o número que o app mostra na Cotação/Demanda.

- `writeFlatPrecos` passa a chamar `religarPrecosDe_(list)`: percorre o PORTIFÓLIO e, **só nas linhas dos produtos
  publicados** cuja célula VALOR não tem fórmula, escreve `precoFormula(L)` (o mesmo VLOOKUP do `ligarPrecos`).
  Produto fora da lista publicada não é tocado, então nenhum preço vira 0 por falta de cadastro.
- O `doPost` devolve `religados` (quantas células) e o app mostra isso no toast; em seguida o app puxa a planilha
  (`syncPull({force:true})`), para a Cotação já aparecer com o preço novo.
- `ligarPrecos` (rodar à mão) continua existindo para refazer a coluna inteira.

## Recomendações compartilhadas (v401)

- Aba nova **`RECOMENDAÇÕES APP`** (KEY | JSON | ATUALIZADO), uma linha por recomendação (`id`), merge por `_u` pelo
  `writeMapApp`; apagadas chegam como `{id, del:true, _u}` e ficam como lápide.
- `doPost`: tipo **`__recom`** (mapa id → recomendação). `GRAVA_MOD.__recom = ['campo','planejamento','admin']`;
  `APP_INVALIDA_.__recom = ['recom_app']`.
- `doGet`: **`recom_app`** (`readMapApp(RECOM_APP_SHEET)`) nos pacotes `planejamento`, `campo` e `admin`
  (`MOD_DADOS`) e em `APP_TODAS_`.
- A aba entra na lista de abas KEY|JSON garantidas/renomeadas junto com MOVIMENTOS APP e RECOM LINKS.
- O app aplica `recom_app` antes de `retornos`, para o retorno do operador casar com a recomendação em qualquer aparelho.
