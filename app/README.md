# App — Planejamento de Safra 26/27

Web app **estático** (sem backend) para planejamento completo por talhão, com
demanda de compras, cotação e DRE orçada. Os dados base saem da planilha
`PLANEJAMENTO_SAFRA_2627.xlsx`; suas edições ficam salvas no navegador
(`localStorage`).

## Como rodar

**Opção 1 — arquivo único (mais fácil):** abra **`planejamento_app.html`** direto
no navegador (duplo clique). É uma versão autocontida (HTML+CSS+JS+dados em um só
arquivo), não precisa de servidor. Gere-a com:

```bash
python3 scripts/build_singlefile.py
```

**Opção 2 — servidor local** (usa `index.html` + `data.json` separados):

```bash
cd app
python3 -m http.server 8091
# abra http://localhost:8091
```

## Publicar no GitHub Pages

Já existe o workflow `.github/workflows/deploy-pages.yml` que publica a pasta
`app/`. Como o token do Actions não tem permissão para **ligar** o Pages
sozinho, é preciso habilitar uma vez (passo único):

1. No GitHub, vá em **Settings → Pages**.
2. Em **Build and deployment → Source**, selecione **GitHub Actions**.
3. Faça o merge desta branch na `main` (ou rode o workflow manualmente em
   **Actions → Deploy app to GitHub Pages → Run workflow**).
4. O app fica em `https://favbalanca-ai.github.io/PLANEJAMENTO-INSUMOS/`.

Enquanto isso, há uma **versão hospedada** pronta (link enviado no chat) e o
arquivo único `planejamento_app.html` para abrir localmente.

## Telas

Desde a v433 o menu é organizado por papel: **📋 Planejar** (o que vai acontecer, a preço estimado), **📈 Resultados**
(o que aconteceu, a custo real das notas), **🧑‍🌾 Campo**, **🚜 Máquinas**, **🗂️ Escritório** (notas, estoque,
financeiro, cadastros) e **👷 Equipe**. A tela inicial (`#/inicio`) escolhe o módulo; o botão ⇄ troca.

- **Painel** — indicadores: área total, demanda de compras (R$), custo de
  insumos, itens sem preço; custo por cultura, compras por classe, maiores compras.
- **Talhões** — criar, duplicar (copiando o plano de outro) e excluir talhões;  lista dos 20 talhões; edite **área** e **produtividade** e o
  cálculo (produção, custo/ha, custo total) atualiza sozinho. Clique para abrir.
  Em todo o app o talhão aparece **só pelo nome** (ex.: "ESTEVÃO"): códigos na frente do nome
  ("NV2-", "TL02-") são escondidos (`tNome`). O código continua sendo o nome da **aba** na planilha e
  aparece discreto só na coluna "Aba" da lista de Talhões e no detalhe do talhão.
- **Talhão (detalhe)** — operações da safra principal e safrinha, com produtos,
  **dose/ha editável**, preço, custo/ha. Cada operação tem uma **máquina**
  (conjunto) sugerida automaticamente pela classe dos insumos e trocável no
  seletor; o custo de máquina/ha entra no subtotal da operação.
- **Demanda de Compras** — consolida a demanda de todos os talhões e subtrai o
  **estoque** (editável): `A comprar = máx(0; Demanda − Estoque)`. Itens sem
  preço podem ter o preço preenchido ali.
- **Estoque → filtro de Saldo** — seletor ao lado da busca: *Todos os saldos · Não zerado · Positivo · Negativo ·
  Zerado* (com a contagem de cada um); combina com a classe, a busca e "só com movimento", e vale também para
  o **Relatório PDF**.
- **NF-e → ♻️ Reclassificar nota já recebida** — em *Compras registradas* (botão na nota vinda do XML, nas duas
  visões) ou na seção *♻️ Reclassificar uma nota já recebida* (lista as notas RECEBIDAS da planilha). Abre a
  conferência de novo (data da entrada anterior, itens do de-para); ao confirmar com **Regravar entrada**, a
  entrada é **substituída** — mesma chave no razão (`[#chave]`), em NFE ITENS, no de-para e em COMPRAS APP —
  sem duplicar. Até a regravação subir, o estoque já desconta a entrada antiga (`subst`). Importar o mesmo XML
  por fora continua bloqueado (a mensagem aponta o Reclassificar).
- **NF-e de SEMENTE** — quando a unidade do produto no app é de sementes (**5MM**, 60MIL…), o fator de conversão
  sai do **nº de sementes da embalagem** lido na descrição da nota ("BIG BAG 5.000.000 SEM", "SC 200.000
  SEMENTES", "5MM", "200 MIL"): ex. 8 bags de 5 milhões + 5 sacos de 200 mil = **8,2** (antes contava 13).
  Memória do de-para com fator 1 numa semente de outro tamanho é recalculada. O fator continua editável.
- **Aviso claro quando a planilha está sem permissão (v270)** — "Baixar e anexar pelo link" (bula/FISPQ) e outros
  pedidos à planilha que voltam com "Você não tem permissão para chamar UrlFetchApp.fetch…" mostram a instrução:
  rodar `autorizarPermissoes` no Apps Script e aceitar (`permAviso`). A função nova no Code.gs pede todas as
  permissões de uma vez (planilha, Drive, internet, Gmail, gatilhos).
- **Recomendação de aplicação também fecha junto com a operação (v377)** — o mesmo da v376 para a recomendação
  comum ligada à operação pelo Campo (`opKey`): `recomFecharPelaOp` / `recomReabrirPelaOp` / `recomConciliarOps`
  (`recomDaOp(key)` junta TS e aplicação). Na aplicação, ao fechar entra no banco de misturas como na aprovação normal;
  ao reabrir a operação a mistura não avaliada é removida.
- **Recomendação de TS fecha junto com a operação (v376)** — quando a operação é concluída direto no Campo
  (Finalizar), a recomendação de TS dela ficava "enviada" para sempre, pedindo baixa que já tinha sido feita. Agora
  `tsFecharPelaOp(key)` marca a recomendação como **aprovada** (`aprov.viaOp`, por quem finalizou), com o realizado
  igual à baixa da operação e **sem mandar saída própria** (`saidaPushed`); o TS da operação fica "feito" com baixa
  vazia + `viaOp`, e `opBaixaEff` mantém a baixa da operação (nada sai em dobro). `tsConciliarOps()` roda ao abrir
  Recomendações e o Campo para fechar casos antigos. O card mostra "Finalizada pela operação concluída no Campo" e,
  em vez de Reabrir, "Ver operação"; reabrir a operação (`tsReabrirPelaOp`) devolve a recomendação para "enviada".
- **Painel do Campo por fase da safra (v375)** — o Painel descobre a fase da fazenda escolhida (`faseAuto`): safrinha
  já plantada → **Safrinha**; algum talhão colhido ou 1ª colheita prevista a ≤ 20 dias → **Colheita**; tudo plantado →
  **Desenvolvimento**; senão **Plantio**. A fase decide a ordem dos cartões (o 1º é o escuro, de destaque) e esconde os
  que não fazem sentido (área colhida e safrinha fora da colheita). Cartões novos: **Área colhida** (talhão colhido =
  "Colhido/ha" preenchido em Resultados ou operação com "colheita" no nome concluída no Campo, `talColhido`/
  `areaColhidaResumo`), **Plantio da safrinha** (`areaPlantadaResumo(tals,'safrinha')`, só talhões com 2ª cultura) e
  **Recomendações finalizadas** (`recomResumo`: em andamento = rascunho/enviada/retorno × finalizadas = aprovada).
  Os cartões de % ganham barra fina. A faixa "Fase: … · automático" tem um seletor para forçar outra fase, guardado só
  no aparelho (`planejamento_painel_fase`); "Automático" volta ao cálculo.
- **Tela Campo do talhão redesenhada (v374)** — as operações ficam numa linha do tempo vertical, com a bolinha
  numerada na cor do status (verde ✓ feita, âmbar em andamento/hoje, vermelha atrasada, cinza pendente, ✕ não
  realizada; a próxima ganha um anel). Concluídas e não realizadas vêm **recolhidas** numa linha só (toque para
  abrir; `campoDoneOpen` lembra as abertas, e `oqAbrir` abre a operação vinda do quadro). Marcador **"Hoje"**
  entre o passado e a 1ª operação futura. Produtos em etiquetas (`.cp-p`; extra verde, tirado da aplicação riscado).
  Cabeçalho compacto: sem o nome repetido, barra fina e texto "N de M concluídas · pendentes · em andamento ·
  atrasadas" (`.cp-progtx`), chips menores. Saiu o selo de status à direita do cartão; o rodapé do cartão virou
  "Registrar execução" (ou "Detalhes" na concluída). Botões de ação e registro não mudaram.
- **Mapa só da fazenda escolhida (v373)** — os pontos de monitoramento com GPS passam pelo filtro da fazenda
  (`mapaPontosMonit`), como os contornos e as anotações já passavam; antes eles entravam no enquadramento e o mapa
  abria as duas fazendas ao escolher uma. O mapa de calor (`calorPontos`) usa a mesma lista.
- **Nº de tanques (v372)** — a caixa "Ajustar vazão para N tanque(s) cheios" da Operação de Campo passa a usar a
  **área a aplicar** (`opAreaDe`, não a do talhão) e carimba a versão (`stampReal`); a recomendação ganha a mesma caixa
  na seção Calda (`recomAjustVazao`, área da recomendação; leva a vazão para o Campo quando é de uma operação).
  `vazaoParaTanques(n, tanque, área)` arredonda para baixo, para nunca sobrar um tanque a mais. Toast diz quantos ha
  cada tanque cobre.
- **Ordem de mistura também na recomendação da operação (v371)** — `recomItensFromOp` devolve os itens na ordem de
  `app.ordem` da operação (os extras não ficam mais no fim) e guarda `iid`/`ei` em cada item; reordenar com ▲ ▼ numa
  recomendação ligada a uma operação grava a ordem de volta em `app.ordem`. PDF, WhatsApp e quadro "Na calda" ficam iguais.
  O complemento (`compl`) também passa para a recomendação.
- **PDF simples da recomendação (v370)** — `exportRecomPDFSimples_` passa a ser o padrão do PDF de aplicação: só campos
  preenchidos (faixa de identificação), tabela de produtos com as colunas que têm dado (ingrediente ativo, carência e
  utilizado só quando existem) e letra maior, calda / condições / segurança em uma linha cada, compatibilidade em uma
  linha (o bloco inteiro só quando há alerta), link de baixa com QR, aviso curto e assinaturas. Na janela "PDF pronto"
  o botão "📋 Versão completa" gera o receituário com todas as seções (`exportRecomPDF(id,'completo')`), e de lá
  "✂️ Versão simples" volta. TS e plantio não mudam.
- **Complementar com similar (v369)** — quando o saldo do estoque de baixa não cobre dose × área, aparece "complementar
  com similar" (Operação de Campo, `campoEstoqueTag`) e o botão "Complementar" na lista de similares da recomendação
  (`recomEstoqueHtml`). `complCalc` divide: o produto fica com a dose que o saldo permite (saldo ÷ área, 3 casas, para
  baixo) e o similar (mesmo ingrediente ativo, com saldo naquele estoque) entra com o que falta, convertido pela
  concentração das bulas quando as duas têm (`concNum`/`complFator`; senão 1 para 1 e aviso). No Campo o complemento vira
  insumo extra logo depois do original na ordem de mistura (`campoComplementar`, `compl` no extra); na recomendação vira
  item abaixo (`recomComplementar`). O par aparece com "↳ complementa X" nas tabelas, no quadro "Na calda" e no WhatsApp.
  Remover um extra renumera `app.ordem`.
- **Ordem de mistura na aplicação (v368)** — no quadro "Na calda (tanque)" do Campo cada insumo tem o número da ordem
  e setas ▲ ▼ (`tankMover`). A ordem fica em `r.app.ordem` do registro da operação (REALIZADO APP, sincroniza entre
  aparelhos) e `campoItems` já devolve os itens nessa ordem: quadro, mensagem de WhatsApp, recomendação criada a partir
  da operação e caixas "Realizado" seguem iguais. Insumo adicionado depois entra no fim; o plano do talhão não muda.
- **Tabela da recomendação no celular (v367)** — a tabela "Produtos — na ordem de mistura" vira blocos no celular
  (nome e dose à esquerda, Total na área e Por tanque à direita, estoque embaixo), sem rolar de lado.
- **Renomear / mesclar produto (v366)** — botão "✏️ Renomear" na tela Estoque (só administrador; `renAbrir/renRender/
  renGravar`). Escolhe o nome antigo e o novo e manda `__renomearProduto {de, para, apagar}`; a planilha troca o nome
  inteiro em todas as abas (razão, operações concluídas, notas, misturas, contagens, transferências, bulas, plano dos
  talhões, PORTIFÓLIO) e devolve a contagem por aba, mostrada no modal. O app troca também nos dados do aparelho
  (`renLocal`: execução, recomendações, compras, contagens, transferências, misturas) e puxa a planilha em seguida.
  Serve para corrigir grafia (o novo não existe: a linha é renomeada) e para juntar cadastros duplicados (os dois
  existem: o histórico vai para o novo, o antigo sai do portfólio).
- **Custo do lote da BioFábrica (v365)** — as linhas da BioFábrica (`movimentacao.bio`) entram no cálculo do custo médio
  (`_custoMedioCalc`): a entrada do beneficiado vale o custo do lote (VALOR UNIT gravado pelo `Code.gs`; "ref." se veio sem
  custo) e a baixa do inóculo sai ao custo médio da data (`_cmKeyBio`). Com isso o cabeçalho CUSTO MÉDIO do beneficiado e o
  custo das aplicações nos talhões refletem (inóculo + meio de cultura + outros) ÷ volume final. O extrato mostra a composição
  (OBS da linha) na coluna NOTA.
- **Ponte BioFábrica no extrato (v364)** — os lançamentos que o app BioFábrica faz no razão pela ponte do `Code.gs`
  (ORIGEM "BioFábrica · …", ver `sync/README.md`) chegam em `movimentacao.bio` e aparecem no extrato do produto como
  "🧫 BioFábrica" (baixa de biológico nas saídas, beneficiado nas entradas). Nada mais muda no app.
- **Extrato do produto mostra ajustes e transferências (v363)** — `estExtratoOpen`: os ajustes de inventário das
  contagens fechadas entram nas listas (falta = saída "📋 Ajuste de inventário", sobra = entrada), com a contagem, a
  fazenda, quem contou, o custo médio e a marca "pendente" até a planilha confirmar; as compras mostram a fazenda de
  destino; seção "🔁 Transferências entre fazendas" (de → para, quem/obs, quantidade, custo), fora das somas porque não
  mudam o total unificado.
- **Contagem física do estoque (v362)** — tela `#/contagem` (botão "📋 Contagem física" na tela Estoque; mesma
  permissão do Estoque). Nova contagem com data, estoque (Unificado · Água Viva · Espora), quem e obs. A tela lista os
  produtos com movimento (`contLinhas`) com **Sistema** (saldo naquele estoque, agora), **Contado** (digitável) e
  **Diferença** calculada ao vivo (contadores: contados, batem, sobra, falta); busca, chips (não contados / contados /
  com diferença), "📥 Colar lista" (`contColarAplicar`: "produto ; qtd", casa pelo nome do portfólio e devolve o que não
  casou) e "produto fora da lista". **Fechar** (`contFechar`) calcula contado − sistema de cada produto contado (em
  branco = não mexe) e grava os ajustes: sobra vira ENTRADA, falta vira SAÍDA, ORIGEM "Ajuste de inventário [#id]",
  LOCAL do estoque (unificada → Água Viva), custo médio. `contAjuste` reflete os ajustes pendentes no saldo até a
  planilha confirmar (`contPendente`); **Reabrir** apaga os ajustes. Fica em `OV.contagem` (aba **CONTAGENS APP**, lote
  `__contagem`).
- **Transferência de estoque entre fazendas (v361)** — na tela Estoque, botão "🔁 Transferir" e painel
  "Transferências entre fazendas" (lista com pendente/✔ e ↩ desfazer). O modal (`transfAbrir/transfRender/transfGravar`)
  pede origem, produto, quantidade, data e observação; o destino é a outra fazenda; mostra os saldos antes → depois e o
  custo médio, e avisa (sem bloquear) quando a origem fica negativa. Cada transferência fica em `OV.transf` (aba
  **TRANSFERÊNCIAS APP**, lote `__transferencia`, merge pelo `_u`) e vira 2 linhas no razão (TRANSF. SAÍDA na origem,
  TRANSF. ENTRADA no destino, mesma etiqueta `[#id]`): o total unificado não muda, só os saldos por fazenda.
  `transfAjuste` soma no saldo o que ainda está pendente (ou desfeito e ainda no razão), sem contar duas vezes depois
  que a planilha confirma (`transfPendente`). Atalho "transferir" no aviso "💡 a outra fazenda tem X" da recomendação e
  da Operação de Campo abre o modal já preenchido com a quantidade que falta.
- **Dois estoques, um por fazenda (v360)** — Água Viva (FA) e Espora (FE) passam a ter saldo próprio; o razão
  MOVIMENTAÇÃO ESTOQUE continua um só, com a coluna **LOCAL**. Unificado = soma; individualizado = filtro.
  `saldoEstoqueDe(produto, local)`; `estoqueEntradas(local)`/`estoqueSaidas(local)` usam `movimentacao.porLocal` da
  planilha mais o que está pendente no aparelho (compra com `local`; baixa pelo estoque do talhão). Regras: o ESTOQUE
  inicial do PORTIFÓLIO e as linhas antigas sem LOCAL são da Água Viva. **Estoque de baixa do talhão**
  (`estoqueDoTalhao`): campo "📦 Estoque de baixa" no painel Culturas do talhão (Automático → pelo prefixo FA/FE do
  empreendimento · Água Viva · Espora), gravado em `OV.talhao[id].estoque` e na coluna ESTOQUE da ÁREA PLANTIO
  (edição `estoque`, também no `addtalhao`). Saídas (`pushSaida`, `opSaidaPayload`, devolução) mandam `local`.
  Entradas: a compra ganha `local` (`compraPayload`); seletor "📦 Estoque de destino" na tela da nota e em Receber
  nota (`rec-local`), sugerido pelo imóvel do produtor (Cadastros → Imóveis → Fazenda no app, `nfeLocalSugerido`),
  senão Água Viva. Tela Estoque: chips **Unificado · Água Viva · Espora** (fica no aparelho) e, no unificado, as
  colunas de saldo por fazenda; o relatório PDF respeita o chip. Recomendação e Operação de Campo mostram o saldo do
  estoque de baixa do talhão e avisam "💡 a outra fazenda tem X — transferir" (a transferência vem na v361). Nada
  bloqueia.
- **Cadastro de máquinas: filtro, renomear e excluir (v359)** — barra de busca (nome, grupo, placa/chassi,
  conjunto, ano, obs) e seletor de grupo com contagem acima da lista (`maqCadFiltra`: esconde os cartões sem
  re-renderizar; contador "N de M"). No formulário de edição há o campo **Nome**: renomear mantém o id `m:…`, então o
  QR das etiquetas, a mensagem do WhatsApp, abastecimentos, OS e checklists continuam valendo (nome repetido é
  recusado). Botão **🗑 Excluir** (`maqCadExcluir`): máquina cadastrada no app sai do cadastro em todos os aparelhos
  (`del:true` na aba MÁQUINAS APP; o histórico fica e mostra o nome); máquina que vem da planilha (CUSTO OPERAÇÃO /
  manutenção) não pode ser excluída, o botão vira **Inativar** (ela voltaria na sincronização).
- **Etiquetas QR por grupo (v358)** — os botões "🏷️ Etiquetas WhatsApp / App" do Cadastro de máquinas abrem a
  escolha dos grupos (Trator, Implemento, Caminhão… com a contagem; "marcar todos / nenhum"; inativas ficam de fora) e
  o botão "Gerar PDF (N etiquetas)". O PDF (`maqEtiquetas(modo, lista)`) sai ordenado por grupo e nome, com um
  título por grupo e cada grupo em sua própria página; o nome do arquivo leva o grupo quando é um só. Na ficha de cada
  máquina há "etiqueta só desta máquina: WhatsApp · app" (`maqEtqUma`).
- **Compatibilidade da calda: análise de mistura (v357)** — na Recomendação, com 2+ produtos, aparece a barra
  "🧪 Analisar mistura" com o chip de risco (🟢 baixo · 🟡 médio · 🔴 alto). Abrindo: **ordem de adição sugerida**
  pela formulação (condicionador → WG/WP → SC → EC → OD → SL → fertilizante → adjuvante/óleo; botão "Aplicar esta
  ordem" no rascunho), **avisos pelas regras** (`mistRegrasPar`: sólido WG/WP com EC, suspensão com EC, fungicida com
  óleo/OD, faixas de pH que não se cruzam, frases de incompatibilidade da bula cruzadas com o outro produto — alcalino,
  óleo, cálcio, cobre —, cálcio com fosfato/sulfato/boro/enxofre, glifosato com cátions/foliar, enxofre com óleo,
  zinco/manganês com fosfato, inseticidas sensíveis a pH alto com produto alcalino, biológico/inoculante com químico,
  cúprico em calda ácida, 4+ produtos), **histórico** do módulo Misturas (a combinação inteira e cada par: quantas
  vezes, eficácia) e o **parecer da IA** (`__misturaIa` pela planilha: risco por par, motivo, o que fazer, ordem,
  pH; guardado na recomendação com data e assinatura dos produtos; se os produtos mudarem, pede novo parecer). Os
  dados vêm da ficha da bula (`mistInfo`: formulação, pH, ativo, obs), depois do catálogo MAPA e da coluna
  ATIVOS/CLASSE. O bloco "Compatibilidade da calda" vai no WhatsApp (até 3 avisos) e no PDF (seção 3). Ao aprovar,
  o risco (regras e IA) vai junto para a aba MISTURAS APP (`compat`). **Nada bloqueia**: sempre termina com "faça o
  teste da jarra".
- **Relatório da timeline lapidado (v505)** — nome do talhão só no título quando o relatório é de um talhão; operações listam todos os insumos com dose e unidade (`.tlr-ins`); cabeçalho do talhão mostra operações atrasadas e a próxima operação; vista "Resumido" (só faixa e números) além de "Detalhado"; mês muito estreito na faixa fica sem rótulo; na impressão de todos os talhões, cada talhão começa em página nova.
- **Relatório ilustrado da timeline, no Campo (v504)** — botão "📄 Relatório" na tela Timeline (todos os talhões ou o talhão aberto) abre `#/tlrelatorio[/id]`: cabeçalho do talhão (culturas, área, operações concluídas, registros, estádio de hoje), a faixa plantio → colheita com as operações (reaproveita a v503) e a linha do tempo mês a mês — plantio, estádios, operações feitas/previstas/atrasadas, monitoramentos, ocorrências, recomendações, aplicações, stand — com a chuva do mês no título do mês e o marcador HOJE. Filtros "Tudo / Só o que já aconteceu / Só o previsto" e Imprimir/PDF. A montagem dos eventos saiu da tela Timeline para `tlSecsDe(t, hist)` (mesma lista nas duas telas). Funções `tlrTalhaoHtml`, `tlrCorpoHtml`, `tlrImprimir`; CSS `.tlr-*`.
- **Linha do tempo dos talhões (v503)** — relatório ilustrativo em Relatórios → "📅 Linha do tempo dos talhões" (`#/reltimeline`): uma faixa por talhão/safra do plantio à colheita estimada (barra cheia = plantio realizado; listrada = previsto), as operações como bolinhas na data prevista (plantio + DAE) ou na data feita (verde feita · amarela em andamento · branca prevista · vermelha atrasada; várias no mesmo dia viram uma bolinha com o número), linha tracejada = hoje. Em cada faixa: plantio, colheita estimada, estádio de hoje, operações feitas/atrasadas com barra de progresso, próxima operação e atividade de campo. Resumo em KPIs, filtros por safra/cultura/"só com atraso" e botão Imprimir/PDF. Funções `rtlDados`, `rtlCorpoHtml`, `rtlImprimir`; CSS `.rtl-*`.
- **Edição antiga de insumo que sumiu da aba é descartada (v502)** — a dose de um insumo que não existe mais na aba do talhão era reenviada para sempre ("insumo não localizado (dose, item 8…)") porque só a troca conferia se o insumo-base ainda existia. Agora a dose segue a mesma regra em `buildFieldEdits`, e `reconcileOverrides` descarta dose/troca/remoção de item que a planilha não tem mais (talhão com aba, operação lida da planilha), avisando no registro "N edição(ões) antiga(s) descartada(s)". Operações extras e talhões novos não são tocados.
- **Aba convertida em Tabela: a planilha diz qual é (v501, Code.gs r)** — o erro "formato de número … coluna com tipo" (aba MISTURAS APP convertida em Tabela no Sheets) derrubava só aquele tipo do lote sem dizer a aba. O Code.gs r responde "a aba "MISTURAS APP" foi convertida em Tabela… botão direito → Converter em intervalo". Só o Code.gs muda; o app espera o carimbo r.
- **Edição pendente mostra o que o app vê na operação (v500)** — abaixo de cada dose/troca/insumo pendente, a linha "O app vê em "OPERAÇÃO n": N insumo(s) — …" lista os insumos-base do último puxar, com o item editado em negrito; se o item não existe mais no app, avisa "edição antiga". Serve para comparar com a lista que a planilha devolve na linha vermelha. Função `pendAppVe`; classe `.pend-ve`.
- **Insumo na linha do título da operação (v499, Code.gs q)** — quando alguém apaga uma linha na aba do talhão e o 1º produto sobe para a própria linha "OPERAÇÃO n", a leitura contava esse insumo mas a gravação não: a dose caía na linha de baixo e a troca de produto dizia "não localizado" para sempre (caso CAPOEIRINHA, operações 10 e 13). Só o Code.gs muda; o app só espera o carimbo q.
- **Edições pendentes mostram a resposta da planilha (v498, Code.gs p)** — cada edição que a planilha recusou ganha uma linha vermelha com o motivo ("insumo não localizado (dose, item 7 de "OPERAÇÃO 3" — na aba essa operação tem 5 insumo(s): …)") e a dica do que fazer. O Code.gs p devolve `erros:[{i,msg}]` (posição no pedido); com Code.gs antigo, pedido de 1 edição atribui a 1ª mensagem a ela. No histórico, o Lote diz qual tipo falhou e por quê (antes só "0"). Erro "formato de número … coluna com tipo" ganha explicação: uma aba foi convertida em Tabela no Sheets. Funções `pendErroGuardar`, `pendErroAmigavel`, `pendSig`; classe `.pend-err`.
- **Reprogramar as próximas: Atrasar/Antecipar por botões (v497)** — o teclado numérico do iPhone não tem a tecla "−", então não dava para antecipar. A janela ganha um seletor "⏩ Atrasar (empurrar) / ⏪ Antecipar" e botões − / + ao lado do número de dias; o campo guarda só o número. Digitar "-3" no computador ainda funciona (vira Antecipar 3). Funções `rpDias`, `rpSinal`, `rpStep`; ações `rpSinal`, `rpStep`.
- **Ficha da bula: a tabela da leitura da IA não trava mais a rolagem (v496)** — depois de "Ler a bula com a IA", a tabela de culturas/doses ficava na parte fixa da ficha e, no celular, empurrava o formulário e o botão Salvar para fora da tela, sem como rolar. Agora o quadro do resultado rola por conta própria (até 1/3 da tela) e o formulário e o Salvar continuam alcançáveis. Só CSS (`.bula-mapa`).
- **Baixar bula/FISPQ pelo link: o motivo fica na ficha (v495, Code.gs o)** — quando "⬇ Baixar e anexar pelo link" falha, o motivo deixa de sumir num aviso rápido: fica escrito em vermelho embaixo do link (ex.: "o site respondeu 403 (bloqueou o acesso automático)"), com a dica de abrir o link, salvar o PDF e usar "Anexar PDF". Sucesso aparece em verde com nome e tamanho. Botão "↗ Abrir" ao lado do link. No Code.gs, a planilha baixa como se fosse um navegador (cabeçalhos de browser) e, se o link abrir uma página HTML em vez do PDF, procura o primeiro link .pdf dentro dela. Estado `bulaBaixaMsg`; classe `.bula-baixa-msg`.
- **Rolar o quadro para os lados (v494)** — no computador, o quadro Operação de Campo ganha: setas ‹ › fixas nas bordas (acompanham a rolagem vertical; um toque rola uma coluna, segurando continua; somem no início/fim), arrastar com o mouse numa área vazia do quadro (cursor de mãozinha), botão "📍 Hoje" nos filtros e na linha do tempo que centraliza a semana/marca de hoje (nos dois modos de visualização) e teclas ← → (uma coluna), Home e End. No celular as setas ficam escondidas e o dedo continua rolando. Funções `oqWrap`, `oqColW`, `oqRolar`, `oqNavRefresh`, `oqIrHoje`; ação `oqHoje`; classes `.oq-scroller`, `.oq-nav`, `.oq-nav-i`.
- **Reprogramar as próximas aplicações pela data aplicada (v493)** — quando uma operação foi concluída em data diferente da estimada e ainda há operações seguintes pendentes no mesmo talhão (mesma safra), aparece o botão "🔁 Reprogramar as próximas": na janelinha do quadro (Operação de Campo), logo abaixo de "Data efetiva", e no cartão concluído da tela Campo, com a dica "📅 aplicada N dia(s) depois/antes do estimado". O modal mostra a operação (estimada × aplicada), o campo "Deslocar as próximas em N dias" (pré-preenchido com a diferença; negativo antecipa) e a lista das seguintes com caixa de seleção, data estimada hoje → nova data e DAE atual → novo. Aplicar grava o DAE de cada operação marcada (`OV.opDae`, o mesmo campo do Planejamento do talhão, que já sobe para a planilha como edição `dae`); as desmarcadas ficam como estão. Nada muda sem apertar o botão. Funções `reprogInfo`, `reprogBtn`, `reprogModal`, `reprogRefresh`, `reprogAplicar`; ações `oqReprog`, `rpAplicar`, `rpFechar`.
- **Contagem por embalagem (v492)** — na Contagem física, cada produto ganha o botão 📦 "Contar por embalagem": uma folha pergunta quantas embalagens **fechadas** há (− / +) e se **tem uma aberta** (quanto ainda tem nela); o app converte para kg/L e mostra na hora "Era X · fica Y" e a diferença (sobra/falta/bate). Dá para somar embalagens de tamanhos diferentes ("+ outra embalagem") e zero embalagem conta como 0. "Salvar e próximo produto" segue para o próximo não contado da lista, como uma caminhada pelo galpão. O tamanho da embalagem vem da ficha da bula (campos Embalagem/Unidade); se não houver, o app sugere pelo que a última nota fiscal trouxe (quantidade ÷ unidades comerciais, quando a unidade da nota é saco/galão/caixa, não kg/L — as entradas por NF-e passam a guardar `qcom`/`ucom`); se não houver nada, você informa, e o valor fica salvo na ficha do produto para as próximas contagens. O desdobramento ("3 × 20 L + 7 L aberta") fica guardado no item da contagem (`itens[produto].emb`) e aparece embaixo do contado. Aviso quando a unidade da embalagem difere da unidade do estoque. Funções `embSugerir`, `embSalvar`, `contSetEmb`, `contEmbOpen/Render/Salvar`; ações `contEmb*`.
- **Rascunhos e retornos também viram cards (v491)** — na vista em cards, recomendações em rascunho (avulsas ou não) e as que aguardam aprovação do retorno deixam de ficar sempre abertas: aparecem como card compacto com o aviso "✏️ rascunho · toque para editar" ou "🔔 retorno aguardando aprovação" e abrem ao tocar. Uma recomendação recém-criada, replicada ou reaberta nasce aberta para preencher. Na vista Lista o comportamento antigo (rascunho e retorno sempre abertos) continua. `recomAberto` passa a olhar `RECOM_UI.vista`.
- **Recomendações em cards (v490)** — a tela Recomendação passa a mostrar as recomendações como uma grade de cards: 3 por linha em tela larga, 2 em tela média e 1 no celular. O card compacto traz talhão, nome da aplicação, área, cultura, alvo, máquina, os 3 primeiros produtos com dose (`+n` quando há mais), a situação da parcial (ha feitos, etapa aguardando aprovação, continuação) e os botões de ação. Clicar no card abre a ficha completa ocupando a linha inteira da grade; rascunhos e retornos continuam abertos. O botão "▦ Cards / ☰ Lista" ao lado da busca alterna com a lista antiga e a escolha fica salva no aparelho (`planejamento_recom_vista`). Finalizadas também em grade. Bloco `.rc-mini` em `recomCard`, ação `recomVista`, `RECOM_UI.vista`.
- **Parecer da IA: antagonismo × sinergismo por grupo químico (v489, Code.gs n)** — a IA passa a identificar o mecanismo de ação de cada ativo (HRAC / FRAC / IRAC) e aplica regras por grupo (ex.: inibidor de ACCase com auxínico, bentazona ou PROTOX = antagonismo; ACCase com ALS; glifosato com cátions; químico com biológico; sulfonilureia com organofosforado no milho = fitotoxicidade; triazol + estrobilurina, atrazina + HPPD, multissítio + sistêmico = sinergismo). Cada par vem com `tipo` (antagonismo, sinergismo, fitotoxicidade, físico-química ou nenhum) e `grupo`; `grupos` traz o mecanismo de cada produto. No painel de compatibilidade aparece o quadro "Antagonismo × sinergismo" (duas colunas, com os grupos de cada produto) e os cartões dos pares ganham o chip do tipo. Parecer antigo mostra o aviso para atualizar. Constante `MIST_TIPO`.
- **Continuar a aplicação com outro equipamento (v488)** — no cartão da operação em andamento, quando já há área aplicada e a recomendação está aberta, o botão "🔁 Continuar com outro equipamento (X ha)" fecha a recomendação atual com o aplicado (aprovada · continuada, utilizado = etapas aprovadas dela) e cria uma nova para o restante com a máquina do planejamento, tanque e vazão do quadro "Recomendação de aplicação", mesmos produtos/doses, alvo e condições copiados e a observação "Continuação: X ha já aplicados com … (Nº …)". Abre o WhatsApp; QR Code e Reenviar passam a ser da nova. Cartões das duas recomendações ganham o chip 🔁; PDF e WhatsApp da nova trazem o aviso. Por dentro, as etapas espelhadas na operação guardam `recomId`: aprovar uma recomendação não apaga as etapas da outra (`recomEtapasParaOp` mescla; aprovação final sem etapas entra como etapa `recomEtapa:0`), o Finalizar lista a etapa da recomendação anterior, `recomFecharPelaOp` atribui a cada recomendação só a baixa dela e `opEtapasInfo` classifica as etapas (espelho / anterior / campo / antiga). Funções `recomContinuar`, `recomContTxt`; ação `opContinuar`.
- **PDF da recomendação sem o quadro "Uso dos produtos" (v487)** — o quadro de utilizado × planejado por etapa (v474) saiu do PDF simples; a baixa continua no app (cartão da recomendação) e na página do operador.
- **Relatório de demanda de insumos no período, por aplicação e talhão (v486)** — na tela "Insumos dos próximos dias": período livre (De / Até; vazio = hoje + 15/30/60 dias; ✕ volta ao padrão), quadro recolhível "Por aplicação e talhão" (cada operação prevista com talhão, área que falta e insumos com quantidade e dose/ha, agrupadas por data) e botão "📄 Relatório PDF" (`exportProximosPDF` / `proxPdfHtml`): cabeçalho com o período, uma ficha por aplicação (talhão, aplicação, cultura, área, situação e tabela de insumos), resumo por produto (necessidade, saldo, pedido + a caminho, falta, situação) e resumo por talhão. `proxEventos(dias, janela)` aceita a janela livre; um período que começa no futuro não inclui as atrasadas.
- **Correção: barra de % some na operação parcial do Campo (v485)** — a v484 deixou de contar a área feita da própria operação quando ela ainda não tem etapas (aplicação parcial registrada pelo Finalizar, antes de "Aplicar o restante"). O quadro voltou a mostrar "◔ 50%" e a janelinha "50% aplicado (110 de 220 ha, restam 110 ha)" nesse caso.
- **Correção: etapas antigas presas na operação (v484)** — a operação do Campo pode ficar com etapas espelhadas que a recomendação não tem mais (sincronização ou versão antiga), mostrando "100% aplicado" e "0 ha restantes" enquanto o operador vê só a etapa 1. Agora: (1) `opEtapasInfo` calcula o aplicado sem contar em dobro e ignorando recomendações já aprovadas (estado antigo); (2) `opEtapasSanear` roda a cada abertura do Campo e no Finalizar, descartando etapas espelhadas que não existem mais ou não estão mais aprovadas na recomendação (recalcula área, baixa e estoque); (3) o Finalizar lista também as etapas só da operação ("Registrada no Campo" ou "Etapa N (antiga, só na operação)") com 🗑 (`opExcluirEtapa`).
- **QR Code da baixa na tela (v483)** — botão "▦ QR Code" no cartão da recomendação (enviada ou parcial) e no cartão da operação em andamento no Campo. Abre uma janela com o QR Code grande para o operador ler direto do celular do gestor, com o aviso "Etapa N · restam X ha de Y (já aplicados …)". É o mesmo link curto do PDF, regravado na planilha na hora (abre na próxima etapa). Botões WhatsApp e "Compartilhar link" (compartilhamento do aparelho ou copia o link). Função `recomQrModal(id)`.
- **Correção: 100% aplicado com etapa duplicada (v482)** — o "Aprovar agora" aprovava a etapa duplicada junto, a operação fechava e, ao voltar para "Em andamento" pelo botão de situação, a operação ficava com as etapas antigas (100%) e a recomendação presa em "aprovada", sem como excluir a etapa. Agora: (1) voltar de Concluída/Parcial para Em andamento/Pendente reabre de verdade (limpa baixa e etapas da operação e reabre a recomendação fechada pelo Campo, que volta a "parcial" com as etapas do operador); (2) a etapa pode ser excluída (🗑) também quando a recomendação foi aprovada pelo Campo e a operação foi reaberta — a exclusão reabre a recomendação e recalcula a operação; (3) o botão "Finalizar (X ha restantes)" usa a área que falta. Funções `recomEtapaExcluivel` e ajustes em `recomExcluirEtapa` e na ação `realStatus`.
- **% aplicado na operação em andamento (v481)** — no quadro de operações do Campo, o cartão de uma operação em andamento/parcial mostra uma barra "◔ 50%" (toque no cartão para ver os hectares) (área já feita pelas etapas do operador, aprovadas ou não, ou pela operação). A janelinha do cartão diz "50% aplicado (55 de 110 ha, restam 55 ha · 1 etapa aguardando aprovação)" e o cartão da operação no Campo ganha o mesmo chip. Função `opAplicado(t, key, r)`.
- **Excluir uma etapa de baixa (v480)** — cada etapa (envio do operador pelo QR Code/link) ganha um botão 🗑 no cartão da recomendação e na janela "Finalizar" do Campo, para envio errado ou duplicado. Ao excluir: o utilizado é recalculado com as etapas que ficaram; se a etapa já tinha sido aprovada, a saída dela é limpa no estoque (recomendação avulsa) ou a operação do Campo é recalculada e reenviada; sem etapa nenhuma, a recomendação volta a "Enviada". Os números das etapas nunca se repetem (`etapaN`), e o link/QR Code é atualizado. Quando as etapas já cobrem a área toda, o Finalizar vem com área 0 e avisa "aprove e a operação fecha sozinha" — o "Aprovar agora" conclui a operação direto.
- **Finalizar no Campo enxerga a baixa parcial (v479)** — quando a recomendação ligada à operação já teve uma etapa (QR Code/link), a janela "Finalizar" mostra o quadro "Já aplicados X ha · restam Y ha" com cada etapa (área, tanques, data, operador e se está aprovada), a área padrão passa a ser o que falta, os volumes vêm com dose × restante e cada produto mostra "já baixado". Se a etapa ainda não foi aprovada em Recomendações, aparece um aviso com o botão "Aprovar agora" (aprova sem sair da janela); ao concluir com etapa pendente, o app pergunta se aprova e soma à baixa. O que foi concluído no Campo entra na recomendação como etapa final, e o utilizado dela passa a ser a baixa total da operação. Reabrir a operação tira só essa etapa final; as do operador ficam.
- **Saldo já baixado na próxima etapa (v478)** — ao abrir o QR Code/link depois de uma baixa parcial, a página mostra antes do formulário o quadro "Já baixado nas etapas anteriores": área feita de total, cada etapa (data, operador, ha, tanques) e, por produto, o que já foi baixado e o que resta do total planejado. Cada cartão de produto repete "Já baixado antes: X · restam Y". O link curto leva o usado por produto (`x`) e as etapas (`ej`).
- **Link de baixa não volta ao início depois de enviar (v477)** — na página do QR Code, depois de "Baixa enviada!", o formulário é trocado por um resumo do que foi enviado (hora, operador, produtos, etapa parcial ou completa) e a barra de envio some; "Fechar" tenta fechar a aba e, se o navegador não deixar, fica o resumo. Reabrir o mesmo link mostra um aviso amarelo: "já enviou uma etapa parcial… esta é a próxima" ou "a baixa já foi enviada em…". O app regrava o link curto (RECOM LINKS) assim que uma etapa parcial chega ou é aprovada, para o QR Code abrir em "Etapa 2 · restam X ha".
- **Baixa parcial em etapas (v476, Code.gs m)** — na página do QR Code o operador responde "Terminou a aplicação?"; em "Não, fiz uma parte" informa quantos tanques fez (ou a área) e o planejado de cada produto acompanha a parte. No app esse envio vira a **etapa 1** da recomendação, que fica no estado novo **"Parcial — aguardando o restante"** (cartão roxo com "55 de 110 ha · restam 55 ha" e a lista das etapas). Cada etapa tem o botão **Aprovar etapa**: a baixa vai para o estoque com etiqueta própria (`id-e1`, `id-e2`…), sem mexer nas outras. O mesmo QR Code/link continua valendo: a página abre em "Etapa 2 · restam X ha" com o planejado só do restante. Quando o operador marca "Sim, completa", a recomendação vai para "Retorno recebido" e a aprovação final aprova as etapas que faltavam. "Encerrar com o aplicado" fecha sem o restante. Recomendação ligada a uma operação do Campo alimenta as etapas e a área feita da operação (parcial → concluída). Reprovar limpa as saídas de todas as etapas. O PDF mostra as etapas no quadro "Uso dos produtos". Precisa colar o Code.gs (m).
- **Link de baixa só com a baixa dos produtos (v475)** — a página que o operador abre pelo QR Code ou pelo link (`retorno.html`) passa a mostrar direto a seção "Dar baixa após aplicar": um cartão por produto com o planejado e o campo do volume usado, nome, observação e o botão Enviar. A receita do tanque (e a seção de plantio/TS) fica recolhida em "Ver a recomendação", para quem precisar. Título vira "Baixa da aplicação" (ou do plantio / do TS).
- **Quadro "Uso dos produtos" no PDF simples (v474)** — quando a recomendação já tem o retorno da baixa, o PDF simples mostra, logo abaixo da tabela de produtos, um quadro próprio com o que foi usado: produto, utilizado, planejado e diferença (com % e destaque a partir de 5%), quem fez a baixa, a data e a observação do operador. A coluna "Utilizado" saiu da tabela principal. Sem retorno, nada muda.
- **Todos os relatórios viram arquivo PDF (v473)** — Produtos por operação (um talhão ou todos), Cronograma (um ou todos), Ficha do talhão, Relatório de estoque, Uso de produtos e Aplicações deixam a impressão do navegador e passam pelo gerador de arquivo, com a janela Compartilhar / Baixar. Nos relatórios de vários talhões cada talhão vira uma página (cabeçalho na primeira, rodapé na última). Só o quadro de operações e o botão "Imprimir" da janela do PDF continuam usando a impressão.
- **Cotação e Relatório de demanda viram arquivo PDF (v472)** — o PDF da Cotação (uma solicitação por fornecedor, com índice) e o Relatório PDF da Demanda deixam de depender da impressão do navegador ("Salvar como PDF", que no celular é confuso) e passam a ser montados como arquivo, igual ao PDF da recomendação: aparece a janela com "Compartilhar" (WhatsApp, e-mail) e "Baixar". Se o arquivo não puder ser montado, cai na impressão como antes.
- **PDF simples da recomendação mais enxuto (v471)** — a coluna "Carência" saiu da tabela (a maior carência vai resumida na linha Segurança: "carência até 60 d (produto)"); o quadro do QR Code ficou compacto (QR menor, uma frase, sem a nota do Android e sem a URL longa, que continua no rodapé da página como link clicável); o aviso final virou uma linha e as assinaturas ficaram mais próximas. O PDF completo não mudou.
- **Ler rótulo, bula e FISPQ por fotos (v470, Code.gs l)** — os botões "Ler o rótulo / a bula com a IA" e "Ler a FISPQ com a IA" aceitam, além do PDF, **fotos da embalagem** tiradas com o celular (até 6 por leitura, escolhidas de uma vez). As fotos são reduzidas no aparelho (1280 px, JPEG) antes de subir e a planilha manda as imagens à IA no lugar do PDF. Serve para os galões de fertilizante foliar que não têm PDF. Precisa colar o Code.gs (l).
- **Composição do fertilizante foliar (v469, Code.gs k)** — na ficha de produto de nutrição, adjuvante ou biológico aparece o quadro **"Composição do fertilizante"**: chips de N, P, K, Ca, Mg, S, B, Cu, Fe, Mn, Mo, Zn, Co, Ni, Si, aminoácidos (total e L-livres), extrato de algas, ácidos húmicos e fúlvicos, carbono e matéria orgânica e "outro componente". Toque num chip para adicionar a linha e informe o teor e a unidade (% m/v, % m/m, g/L, g/kg); o resumo aparece embaixo. Ao salvar, a composição fica na ficha (`comp`, aba BULAS APP, coluna JSON) e preenche o "ingrediente ativo" se estiver vazio (ex.: "N 8% + S 3% + Zn 2% + L-aminoácidos 50 g/L"). A leitura do rótulo pela IA preenche o quadro sozinha. Os nutrientes cadastrados entram nas regras de mistura (cálcio, zinco, manganês, boro, enxofre, cobre…). Precisa colar o Code.gs (k).
- **Total na área com no máximo 1 casa decimal (v468)** — nos PDFs da recomendação (simples e completo) e no PDF do talhão, a coluna "Total (… ha)" passa a arredondar para no máximo uma casa: 164,984 kg → 165 kg; 4,999 L → 5 L; 12,34 L → 12,3 L. A dose/ha e o volume por tanque não mudaram.
- **Rótulo de fertilizante lido pela IA (v467, Code.gs j)** — para produto de nutrição, adjuvante, biológico, inoculante ou condicionador, o botão da ficha vira **"Ler o rótulo com a IA"**: a planilha lê o rótulo ou a ficha técnica em PDF e preenche nutrientes e componentes (viram o "ingrediente ativo"), registro MAPA no formato de fertilizante, formulação pela natureza física, embalagem, doses por cultura e observações de mistura. O pH e a densidade do produto entram na análise de mistura (guardados em `fq`, sem apagar uma FISPQ já lida). Se uma "bula" não tiver ingrediente ativo, a planilha relê sozinha como rótulo. Precisa colar o Code.gs (j).
- **PDF da recomendação sem o bloco "Compatibilidade da calda" (v466)** — o resumo da mistura (risco, ordem sugerida e lista de avisos) saiu dos dois PDFs da recomendação (simples e completo). A análise continua no app, no painel "Analisar mistura", e a mensagem de WhatsApp continua com o resumo curto.
- **Ordem da IA explicada e aplicável (v465)** — no parecer, a "Ordem de adição (IA)" diz se é a ordem atual da recomendação, se é igual à das regras ou onde difere (posição a posição: "Regras: 2. X · 3. Y — IA: 2. Y · 3. X"), e ganhou o botão **Aplicar ordem da IA** (recomendação em rascunho ou operação do Campo não concluída). O botão das regras passou a se chamar "Aplicar ordem das regras". Se os produtos mudaram desde o parecer, o app pede um novo em vez de reordenar.
- **Parecer da IA: por que não chegava (v464, Code.gs i)** — com 7 produtos a IA tinha de descrever 21 pares e a resposta estourava o limite de tamanho; o JSON vinha cortado, a planilha devolvia "fora do formato" e o app só mostrava um aviso rápido. Agora o limite de saída cresce com o nº de pares, o JSON cortado é reparado e, se ainda não der, a planilha faz uma 2ª chamada compacta (só pares com risco médio/alto). O app passa a mostrar a falha **dentro do painel**, com a hora, o motivo e uma dica (muitos produtos, rede, chave da IA, Code.gs antigo), e guarda o aviso da planilha no parecer ("listou só os pares com risco médio ou alto"). Precisa colar o Code.gs (i).
- **FISPQ na análise de mistura (v463, Code.gs h)** — na ficha da bula, o botão **"Ler a FISPQ com a IA"** manda o PDF da FISPQ (anexado ou link do Drive) à planilha, que extrai com a IA o que pesa na calda: pH do produto, densidade, solubilidade em água, ponto de fulgor, perigos (inflamável, corrosivo, oxidante), solventes, materiais incompatíveis (seção 10), reatividade e frases sobre mistura. Fica guardado na ficha (`fq`, aba BULAS APP, coluna JSON) e aparece num quadro na ficha. A análise de mistura ganhou regras pela FISPQ: material incompatível cruzado com os outros produtos (oxidante, ácido, alcalino, cobre, metais, amônio, óleo/solvente, enxofre, cálcio), ácido com alcalino pelo pH do produto, solvente aromático com fungicida, oxidante com biológico, dois inflamáveis, sólido pouco solúvel e a frase da FISPQ sobre mistura. O parecer da IA recebe a FISPQ de cada produto e o painel mostra quais produtos têm FISPQ lida. Precisa colar o Code.gs (h).
- **Veredito da calda inteira e histórico resumido (v462, Code.gs g)** — a IA passa a avaliar a calda completa (todos os produtos, doses e volume) antes dos pares e devolve um **veredito** (Calda aprovada / Aprovada com cuidados / Mistura não recomendada), os **pontos-chave** e o que observar no **teste da jarra**. O painel mostra o veredito em destaque, os pontos-chave, os pares com atenção (os sem problema recolhidos), a ordem da IA, pH, jarra e avisos, com data/modelo e o botão no rodapé. As regras do app também dão um veredito. O histórico virou uma linha ("7 de 21 pares já usados juntos · 6 eficazes · 14 nunca juntos" ou "já aplicada 2× · última em…") com "ver os pares" recolhido. Cabeçalhos sem emoji, mais sóbrios. Pareceres antigos (sem veredito) derivam o veredito do risco e pedem atualização. O texto do WhatsApp/PDF traz o veredito. Precisa colar o Code.gs (g).
- **Painel "Compatibilidade da calda" redesenhado (v461)** — resumo no topo (risco pelas regras, parecer da IA, avisos e histórico), ordem de adição em etapas numeradas com a sigla da formulação e uma legenda única, avisos em cartões por gravidade (grave, atenção, leve, informação) com os repetidos juntados (ex.: "X, Y e Z (fungicidas) com RUMBA (óleo)…"), histórico em fichas (pares já usados com ×N e eficácia; "nunca aplicados" recolhido) e o parecer da IA em cartões por par (o grave primeiro, os sem problema recolhidos), com o resumo em destaque, a ordem da IA comparada à das regras, pH e dicas. Sem parecer, um cartão explica e chama o botão; enquanto carrega, mostra um indicador. A letra do painel não encolhe mais no celular.
- **Data de execução automática (v460)** — na tela Campo, uma operação concluída, parcial ou com baixa no estoque que esteja sem "Data de execução" ganha a data sozinha: a da etapa finalizada, senão o dia da última alteração da operação, senão hoje. Vale para todos os caminhos (modal Finalizar, retorno do operador, recomendação, planilha ou outro aparelho) e a data já digitada nunca é mexida. A baixa enviada ao razão (MOVIMENTAÇÃO ESTOQUE) continua levando essa data.
- **Quadro "Na calda" no celular (v459)** — na tela Campo, o quadro da calda (e o de sólidos) deixou de ser uma tabela cortada na lateral: no celular cada insumo vira um cartão com o nome e as setas de ordem na mesma linha, a dose/ha embaixo, "Total na área" à esquerda e o campo "Por tanque" inteiro à direita (com a embalagem logo abaixo). Os recuos acumulados dos cartões da operação foram reduzidos no celular (a tabela tinha 246 px de largura em 390; agora ~300). No computador continua tabela, só com nome em negrito e setas à direita.
- **Volume da cotação: % e edição por produto (v458)** — na barra da Cotação, o campo **% do volume** aplica um percentual a todos os produtos (50 → metade de cada volume calculado). A coluna Qtd virou um campo: digite o volume que quer cotar (ex.: ARADDO 1.000 L); o digitado fica amarelo, mostra o calculado embaixo e não é afetado pelo %. Apagar o campo volta ao calculado; volume 0 deixa o produto fora. Valor ref., subtotais, faixa, PDF e CSV usam o volume editado; o PDF avisa "volumes a X% da demanda" quando o % não é 100. O botão "↺ Volumes calculados" desfaz tudo. Vale para a sessão.
- **Escolher os produtos da cotação (v457)** — cada produto da Cotação ganhou uma caixa de marcação (todos começam marcados). Desmarque o que não quer cotar agora: a linha fica riscada, o subtotal do fornecedor e a faixa passam a contar só os marcados, e o PDF e o CSV saem só com eles. Botões "☑ todos / ☐ nenhum" em cada fornecedor e "Marcar todos" na barra. A seleção vale para a sessão (volta tudo marcado ao reabrir o app).
- **Ignorar estoque = demanda inteira (v456)** — com a caixa ligada, "A comprar" (e a Qtd da Cotação) passa a ser a demanda inteira do planejamento, sem descontar nem o que já foi aplicado no campo. Até a v455 o já aplicado ainda era descontado, e um produto com muita aplicação registrada (ex.: demanda 1.392 L, aplicado 1.072 L) aparecia com 320 L a comprar mesmo com a caixa ligada. Textos da tela, da conta por item e dos PDFs atualizados.
- **Relatórios avisam "estoque ignorado" (v455)** — com a caixa ligada, o Relatório PDF da Demanda mostra o cartão "Estoque: ignorado", a coluna Estoque marcada como "(ignorado)" e o rodapé com a fórmula sem estoque; a solicitação de cotação em PDF traz "quantidades sem descontar o estoque" no subtítulo. As quantidades já seguiam a caixa desde a v454; agora o papel diz isso.
- **Cotação segue a caixa "ignorar estoque" (v454)** — a Cotação ganhou a mesma caixa da Demanda (é um só estado: ligar numa tela liga na outra). Ligada, a Qtd a cotar vira a demanda inteira menos o já aplicado, mais produtos entram na lista, e o CSV e a solicitação de cotação em PDF saem com essas quantidades. O aviso no topo diz "estoque ignorado".
- **Ignorar estoque na Demanda (v453)** — na aba Demanda de compras, ao lado de "só itens a comprar", a caixa **ignorar estoque** faz o "A comprar" ser a demanda inteira do planejamento (menos o que já foi aplicado), sem descontar estoque, em pedido e a caminho. A faixa passa a dizer "A comprar (sem estoque)", a conta de cada item mostra "(estoque ignorado)" e o Relatório PDF registra o filtro. É um filtro da sessão: ao desligar, tudo volta ao cálculo normal. A Cotação continua usando o cálculo com estoque.
- **Trocar a unidade em Preços (v452)** — a unidade digitada em Preços era desfeita na hora, porque a unidade do PORTIFÓLIO da planilha manda (regra v248) e o app a restaurava antes de a troca chegar à planilha. Agora a troca fica guardada no item (`unApp`), o campo aparece em amarelo com a explicação, um aviso diz que a nova unidade vai para a coluna UN do PORTIFÓLIO quando você **Publicar preços**, e o app usa a unidade nova nos outros módulos enquanto isso. Quando a planilha acompanha, a marca some sozinha. O campo ganhou lista de sugestões (L, kg, sc, un, t…). Digitar em Preços também não altera mais o formulário de Produtividade por engano.
- **Demanda do planejamento na frente (v451)** — na aba Demanda, no celular, o número de cada produto passa a ser a
  **Demanda** do planejamento (quantidade + unidade), e o cabeçalho vira Produto | Demanda; **A comprar** fica no
  detalhe do cartão (toque) e na aba **Cotação**, que já lista só o que falta comprar por fornecedor (botão
  "🏷️ A comprar (Cotação)" na barra). O grupo da classe mostra "demanda R$ … · a comprar R$ …" e ordena pela
  demanda. No computador todas as colunas continuam.
- **Insumos planejados × aplicados na própria timeline (v450)** — tocar numa operação ou aplicação da Timeline abre o
  detalhe **no lugar** (`tlDet`, `tlDetOpHtml`/`tlDetRecHtml`), sem sair da tela: operação → tabela insumo · planejado
  /ha · aplicado /ha (≠ em vermelho quando a dose aplicada difere; produtos tirados da aplicação riscados; extras
  marcados), com situação, data e área feita; recomendação → produtos e doses, alvo e área. Tocar de novo fecha. O link
  **abrir no Campo ›** / **abrir a recomendação ›** dentro do detalhe faz o que a v449 fazia no toque.
- **Timeline clicável (v449)** — cada item da Timeline (visão geral e do talhão) abre a sua tela: operação prevista ou
  realizada → cartão da operação no Campo, já expandido (planejado × realizado; ação `oqAbrir` com a chave da operação);
  aplicação/recomendação → a recomendação no talhão, já aberta e rolada até ela (`tlRecAbrir`, `RECOM_FOCO`,
  `data-rid` no cartão); registro de ocorrência → o detalhe (já existia). `tlLinkAttrs(e)` decide o link pelo que o
  evento carrega (`ocId`, `key`, `recId`); a seta › marca o que abre.
- **Estoque de grãos por safra (v448)** — em Grãos e vendas, cada cultura do "Estoque de grãos (balança)" ganha a
  linha **por safra e produto** (`pesDetalheHtml`): cada linha da aba Estoque da balança com colhido, vendido,
  colhido − vendido e o **saldo que a própria balança mostra**. Alerta **⚠ incoerente** na cultura quando vendido >
  colhido (faltam entradas na balança ou há safras/produtos duplicados) ou quando o saldo da balança não bate com
  colhido − vendido; a linha culpada fica marcada.
- **Nota sem status na planilha (v447)** — causa real das notas da BASF e da Syngenta "sumidas": a linha delas na
  NFE RECEBIDAS estava com **STATUS em branco** (OBS "cancelamento recebido antes da nota"), e nota sem status não entra
  em lista nenhuma do app. A planilha agora recupera essas linhas (`nfeConsertaStatusVazio_`, em toda captura e ao abrir
  a lista) e o `processarXmlNfe` só mantém o status quando a linha já existente é CANCELADA. Só Code.gs (`2026.12.02-f`).
- **Onde está a nota? (v446)** — em Notas, campo "🔎 Onde está a nota?" (`nfeOndeBuscar`, `NFE_ONDE`): procura por
  nº, fornecedor, produtor, chave ou produto em **todas** as notas da planilha (`nfe_lista` com `status=TODAS`, cache de
  1 min), em qualquer status, e mostra status, OBS, quando foi lida e a origem, com o botão certo para cada caso:
  Conferir (a classificar), Reabrir e conferir (ignorada), Receber nota / Reabrir (em trânsito, a entregar),
  Reclassificar (recebida). Sem resultado = o XML nunca entrou na planilha.
- **Correções da v444 (v445)** — a faixa das ignoradas não lista mais as **notas de saída emitidas pelos próprios
  produtores** (devolução, remessa, transferência: o "destinatário fora da lista" é o comprador, não há o que cadastrar;
  a planilha passa a gravar OBS "nota de saída emitida pelo produtor para …"). O painel Pasta de XML ganha os chips
  **📥 N esperando na Entrada há X** / **🔒 N lido(s) preso(s)** (`nfe_lista.entrada`, `nfeEntradaSaude_`), e o painel abre
  sozinho quando há arquivo esperando há mais de 1h30.
- **Notas que ficam de fora (v444)** — caso real: XML da BASF e da Syngenta eram lidos todo dia e não apareciam,
  porque o destinatário não estava na lista PRODUTOR (nota IGNORADA) e uma automação recopiava os mesmos arquivos para a
  Entrada a cada hora, empurrando o registro "ignorada" (com o CPF e o botão) para fora do histórico. Agora: faixa
  **🙈 N nota(s) ignorada(s)** no topo de Notas (`nfeForaHtml`, dados de `nfe_lista.fora`: por CPF/CNPJ, quantas notas,
  valor, exemplos) com **➕ Cadastrar como produtor** (ação `nfeProdutor` já existente: a planilha reabre as notas); o
  histórico de leitura mostra **×N** quando o mesmo XML foi lido N vezes (a planilha junta as repetidas no registro
  original, `_nfeHistJunta_`); no diagnóstico por arquivo a ignorada ganha o botão Cadastrar produtor e aparece a situação
  **"Lida, presa na Entrada"** (lida, mas a planilha não conseguiu tirar o arquivo: é de outra conta — apague à mão); o
  sino avisa "N XML esperando na NFe/Entrada há X" (nunca lidos), "N arquivo(s) lidos presos" e "N nota(s) ignorada(s):
  destinatário fora da lista" (`nfe_resumo.pasta.fila/filaMin/presos/fora`).
- **Apropriação das peças das notas (v443)** — na conferência da NF-e, um item marcado como **Máquina** pode ficar
  **sem máquina** ("🔧 Máquina · apropriar depois", `nfeItemStatus` = `maqdepois`): a nota é confirmada mesmo assim e a peça
  vai para a aba MANUTENÇÃO MÁQUINAS como "a definir". **➗ Dividir entre máquinas** (`nfeRateioEditorHtml`, `it.rateio =
  [{maq, pct}]`): o custo e a quantidade são rateados pelos %, o payload leva `rateio` e a memória DE-PARA guarda
  `"A:60|B:40"` (`nfeRateioTxt`/`nfeRateioDeTxt`) — a próxima nota do fornecedor com o mesmo código já vem dividida.
  Tela nova **🔩 Peças das notas** (`#/pecasnotas`, módulo Máquinas → ⋯ Mais; permissões maquinas/admin; `V.pecasnotas`,
  `pnLinhas` agrupa as linhas de `DATA.manutencao` pela peça — `CHAVE-nItem`, partes `-k` são o rateio): filtros
  Sem máquina / Todas / Por máquina, busca, por linha o campo máquina (ou **dividir** / **oficina**) e o tipo; **Salvar**
  envia `__manutAjuste [{id, maquina, destino, tipo, rateio, lembrar}]` (`pnSalvar`) e atualiza a lista local
  (`pnAplicaLocal`). O sino avisa "🔩 N peça(s) de nota sem máquina"; a tela Manutenção tem o link com a contagem.
  Cadastro de máquinas ganha **Marca** e **Modelo** (`m.marca`, `m.modelo`): a IA da planilha recebe nome + detalhes
  (marca, modelo, ano, identificação) para casar "filtro JD 6110" com a máquina certa.
- **Pasta de XML sem buracos (v442)** — em Notas, o "Diagnóstico da pasta" virou o painel **📁 Pasta de XML**
  (`nfeDiagHtml(c, L)`): chip do **gatilho de 15 min** (a planilha informa `gatilho` em `nfe_lista`/`nfe_diag`; sumiu →
  botão **Recriar gatilho**, ação `nfe_gatilho`), **Arquivo por arquivo** (`nfeDiagCarregar` → `nfe_diag`: cada
  `.xml/.zip/.pdf` da NFe/Entrada, Rejeitados, Lidos e pastas extras com data, pasta e situação — nova, lida, repetida,
  a classificar, recebida, ignorada com o motivo, rejeitada com o motivo, **fora do prazo**, **nunca lida**, na fila —
  filtros Todos/Problemas/Ignoradas/Em dia, e por linha **↩ Reler** no rejeitado (`nfe_reler`: volta o arquivo para a
  Entrada e busca na hora), **Reabrir** na ignorada e **▶ Ler agora** no que nunca foi lido (`nfe_ler`); mostra a lista
  PRODUTOR da CONFIG NFE para explicar as ignoradas) e **🧹 Varrer tudo** (`nfeVarrer`: a planilha lê as pastas extras
  inteiras em rodadas de ≈40 s, `nfe_varrer`, e guarda onde parou; o app chama de novo até terminar, com ⏳/Parar,
  Continuar de onde parou e Recomeçar do zero). O sino avisa o administrador quando o gatilho sumiu, a busca parou,
  a última leitura teve erro/rejeitado ou ficou pela metade (`nfe_resumo.pasta`, `nfePastaSaude_`). Correção na
  planilha: a busca normal desce em **todas** as subpastas da pasta extra (antes só nas criadas/alteradas no prazo —
  a data da pasta não muda quando um XML entra nela, e esses XML ficavam de fora).
- **Bloqueio dos lançamentos do Financeiro (v441)** — CONFIG APP → `FINANCEIRO BLOQUEADO` = SIM (vem no pacote
  como `config_app.financeiro.bloqueado`; `finBloqueado()`). Com o bloqueio: faixa 🔒 no Financeiro
  (`finBloqBanner`), os botões de criar/editar/baixar/cancelar/reabrir título, lote, conciliação do banco (`bk*`)
  e fechamento somem (CSS por `body[data-finbloq="1"]`, posto em `applyModule`), o clique é barrado
  (`FIN_ACTS_BLOQ`), `finPost` recusa e a planilha recusa `__titulo/__baixa/__concilia/__fechamento/__finArquivo/
  __bancoIa` (`finBloqueado_` no Code.gs). Consulta continua livre; títulos que nascem da classificação das notas
  continuam entrando. Liga/desliga em **Escritório → Cadastros** (admin, `finBloqueioHtml` → `cadPost('financeiro',
  {bloqueado})` → `__cadFin` tipo `financeiro` → `configAppGravar_`).
- **Resultado por atividade (v440)** — tela `#/atividades` (`V.atividades`, módulo Resultados, no ⋯ Mais do
  celular; atalho em Resultado por talhão). `atividadesCalc()`: linhas do `resultadosCalc` somadas por
  `atividadeDaCultura` (área, receita, insumos, máquinas, arrendamento + estrutura, impostos/financeiro, margem,
  real com o orçado entre parênteses, R$/ha, margem %), vendas da safra ativa por atividade (`vendaSafra`), bloco
  **Geral** = títulos PAGAR pagos da safra ativa sem talhão (pela emissão, fora `FIN_CAT_FORA`) por categoria, e o
  chip **Ratear o Geral pela área** (`RES_UI.ativRateio`) que distribui esse total entre as culturas na proporção da
  área ("Margem após rateio"). Atividades sem talhão (Laranja, Semente, Bovinos…) aparecem só com a receita das
  notas. Barras R$/ha por atividade (`svgBarrasTal`).
- **Safra em tudo pela data (v439)** — sem coluna nova: `tituloSafra(t)` = `safraDeData(emissão || vencimento ||
  pagamento)`; `safraIntervalo(nome)` e `dentroSafra`. **Financeiro → Títulos**: seletor "Safra" (`FIN_UI.safra`,
  `#fin-safra`; sem filtro, cada linha mostra a safra ao lado da categoria). **Painel do Financeiro**: chips "Safra
  2025/2026 · Safra 2026/2027" entram como período (`pnPer='safra:<nome>'`, padrão = safra ativa; 12 meses / ano /
  tudo continuam). **Painel da safra (realizado)**: títulos pagos só da safra ativa pela emissão; combustível, OS e
  peças das máquinas só com data dentro da safra ativa (`_maqCustosCalc`, sem data não exclui) — isso vale para a
  Frota também (custos e horas "da safra"). Vendas já entram pela safra de origem (v438) e baixas de insumos pela
  safra do plano.
- **Safras e atividades (v438)** — primeiro passo da divisão de custos por **ano-safra** (julho → junho) e por
  **atividade** (centro de custo: Soja, Milho, Sorgo, Feijão, Laranja, Semente de forragem, Bovinos, Geral). Tudo em
  `OV.ativ` → aba **ATIVIDADES APP** (KEY|JSON, payload `__atividades`, merge por `_u`): `safra:<nome>` {ini, fim},
  `ativ:<slug>` {nome, grupo, ativo}, `venda:<chave>` {safra}. Helpers: `safrasLista` (cadastradas + nomes do módulo
  Preços, datas padrão pelo nome), `safraDeData`, `safraAnterior`, `atividadesLista` (cadastradas + `ATIV_PADRAO`),
  `atividadeDaCultura`. **Safra de origem das vendas**: `vendaSafraAuto(v)` (na safra da data da venda, antes da 1ª
  colheita da cultura registrada no Campo — `colheitaIniCultura` — ou, sem colheita, no 2º semestre, o grão é da
  safra anterior; 2ª safra colhida em 2026 = 2025/2026), `vendaSafra(v)` (correção manual > automática),
  `vendaSafraSet`. **`vendasDe(emp, seq, safra)`** passa a filtrar pela safra de origem (padrão: safra ativa; `null`
  = todas) — o preço real das vendas em Resultados deixa de misturar grão da safra passada. **Grãos e vendas**: tabela
  agrupada por safra de origem (vendas de safras anteriores apagadas), bloco "Safra de origem de cada nota" com
  seletor por nota, e "+ N da safra anterior" na Posição dos grãos. **Cadastros** ganha o painel "📅 Safras e
  atividades" (`safrasAtividadesHtml`: datas das safras, nova safra, atividades com grupo e em uso). Próximos
  passos: títulos com SAFRA e ATIVIDADE (v439) e Resultado por atividade (v440).
- **Orçado × realizado por mês (v437)** — tela `#/orcamento` (`V.orcamento`, módulo Resultados; no celular,
  Relatórios e Sincronizar de Resultados vão para o ⋯ Mais). `orcMesCalc()` monta dois mapas mês → conta → R$:
  **orçado** = insumos (dose × área × preço de referência, conta "Insumos · classe") e máquinas (custo-hora
  planejado) no mês previsto de cada operação (`opDataPlan`), receita e "Impostos e financeiro" no mês da
  colheita prevista (`colheitaPrevDe`), arrendamento e estrutura diluídos pelos meses da safra (1º mês previsto →
  última colheita); **realizado** = baixas de insumos a custo médio (`usoProdutosDe`, por data), combustível
  (`abastLista`/`abastCusto`), OS (`osValor`) e peças da MANUTENÇÃO MÁQUINAS por data, títulos PAGAR pagos por
  categoria na data da baixa (`finBaixasDe`; categorias de insumo/combustível/manutenção/venda ficam fora, como no
  Painel da safra) e vendas (`DATA.vendas`), com impostos e financeiro em % sobre elas. Chips Mensal/Acumulado
  (`ORC_UI.modo`), seletor de conta (`#orc-conta`: todas, Receita ou uma despesa), gráfico `svgOrcMes` (barra
  clara = orçado, escura = realizado), tabela por mês com diferença e resultado, aviso do que ficou "sem data".
- **Insumos dos próximos dias (v436)** — tela `#/proximos` (`V.proximos`; menu de Planejar e do Campo, no ⋯ Mais do
  celular; atalhos na Demanda e no Painel de Campo). Chips 15/30/60 dias (`PROX_UI.dias`). `proxEventos(dias)` =
  operações não encerradas com data prevista (`opDataPlan` = plantio previsto + DAE) até o fim da janela, atrasadas
  incluídas, com dose × área que falta fazer por produto (máquinas de fora). `proxCalc` confronta por produto:
  necessidade × saldo (`saldoEstoqueDe`), em pedido, a caminho (NF-e a entregar + em trânsito) e prometido em
  recomendações pendentes (`recomComprometido`); situação *saldo cobre* / *depende do que está a caminho* /
  *comprar* (falta a preço de referência). Indicadores, calendário do mês (janela sombreada, atrasadas em
  vermelho, chip abre o talhão no Campo), agenda em lista e tabela por produto. Avisa quantos talhões têm
  operações sem data prevista.
- **Comparativo da safra (v435)** — tela nova do módulo Resultados (`#/comparativo`, `V.comparativo`): (1) cartões
  **Planejamento × Realizado** (área, produtividade, produção, ponto de equilíbrio); (2) **barra por indicador**
  (seletor `#cmp-ind` com os 11 indicadores de `CMP_IND`, `RES_UI.cmpInd`) com a diferença em valor e %; (3) **tabela**
  com Orçado p/ safra · Orçado atual · Realizado · Diferença (`cmpMetricas(rows,'orc'|'real')`, `cmpDif`);
  (4) **📌 Congelar orçamento da safra** (`orcCongelar`): guarda a foto do plano de hoje em `OV.safraFecho` com
  `id 'orc:<safra>'` e `tipo:'orcamento'` (mesmo canal `__safraFecho` → aba FECHAMENTOS SAFRA; `safraLista` ignora
  esse tipo), que vira a coluna "Orçado para a safra"; Recongelar substitui, Apagar remove (`orcApagar`). Sem foto,
  a diferença usa o orçado atual. O **comparativo entre safras** (v418) saiu do Painel da safra e mora nesta tela.
- **Abas da planilha em grupos (v434)** — só Code.gs: menu **🌱 Planejamento** na planilha com *Organizar abas*
  (ordena e colore por grupo, sem renomear), *…e esconder as internas do app*, *Mostrar todas* e *Desfazer*. O app
  só sobe `GS_ESPERADO` para `2026.11.29-c` (ver `sync/README.md`).
- **Módulos por papel (v433)** — o menu passa a ter 6 módulos de navegação (`MODULOS`): **📋 Planejar** (tudo
  estimado: Painel, Talhões, Culturas, DRE, Demanda, Cotação, **Preços de referência** e **Cadastrar insumos** —
  que vieram do antigo módulo Preços —, Máquinas do plano, Catálogo), **📈 Resultados** (novo, tudo real: Resultado
  por talhão `#/resultados`, **Painel da safra** `#/painelsafra`, **Patrimônio** `#/patrimonio`, **Grãos e vendas**
  `#/graos`, Relatórios), **🧑‍🌾 Campo**, **🚜 Máquinas**, **🗂️ Escritório** (antes "Administrativo": Notas, Receber,
  **Estoque — só aqui**, Contratos, Pendências, Financeiro, Cadastros) e **👷 Equipe** (antes "Tarefas"). As
  **permissões não mudam**: a planilha e o Code.gs continuam com as chaves `planejamento`, `precos`, `campo`,
  `admin`, `tarefas`, `maquinas` (`PERMS`); o app traduz com `MOD_PERMS` (quem tem `planejamento` ou `precos`
  entra em Planejar; Resultados abre com `planejamento`) e `TELA_PERMS` (telas compartilhadas/herdadas; `telaPerms`).
  `podeTela` confere por permissão e a lista de telas marcáveis em Usuários vem de `permTelas(p)` (uma caixa por
  permissão, com `PERM_INFO`; "Preços" libera só Preços, Cadastrar insumos e Catálogo dentro de Planejar). Quem só
  tinha Preços continua entrando direto na tela Preços. `currentModule` traduz `precos` salvo no aparelho para
  Planejar. `painelSafraBody` não repete mais o Patrimônio (tem tela própria).
- **Preço real onde é realizado (v432)** — regra: o módulo Preços dá o **preço estimado** (PORTIFÓLIO · VALOR,
  `precoDe`) para tudo que é plano (talhão, DRE, Demanda, Cotação); o **preço real** é o da entrada da nota no
  estoque (`custoMedioDe`/`custoMedioInfo`, custo médio ponderado das NF-e) para tudo que já aconteceu. Fechados
  os pontos que ainda usavam a lista no realizado: (1) **Patrimônio**: estoque de insumos do ativo circulante a
  custo médio (`estoqueValorInfo` → `{valor, ref, nRef}`; o cartão mostra "ref." e quantos produtos ainda estão a
  preço de referência); (2) **Assistente**: o resumo do estoque traz `custoMedioUn`, `valor` a custo médio e
  `precoReferencia:true` nos produtos sem nota; (3) **Resultados**: nas operações ainda não concluídas, o
  planejado é valorado por dose × custo médio do estoque (`custoInsumoRealSeq`), caindo no preço de referência só
  para produto que nunca teve nota; (4) **Relatório de estoque (PDF)**: Entradas pelo valor pago nas notas e
  Saídas ao custo médio do dia (por fazenda: quantidade × custo médio), com a contagem de produtos a referência;
  (5) **Fichas do Agro1** (`_agro1Ficha`): `valor` a custo real da saída (`custoSaidaOp`) e `valorRef` a
  referência; (6) **Produtos similares** na recomendação mostram o custo médio do que está no estoque;
  (7) **Receber nota sem XML**: nova coluna **valor unitário** por produto (`data-reci="custo"`, placeholder = ref.);
  vazio = entra como referência (`preco:0`, o custo médio marca "ref.") com confirmação, em vez de fingir que a lista
  foi o preço pago.
- **Carimbo do Code.gs (v431)** — toda resposta da planilha traz `gs` (`CODE_GS_VERSAO`); o app guarda em `GS_VER`
  (`gsVerSet`, `localStorage planejamento_gs_ver`) a partir do `syncPost`, do check leve e do `_srv` da puxada. Em
  **Sincronizar** aparece "Code.gs publicado na planilha: X ✓" ou um aviso quando é diferente de `GS_ESPERADO`
  (com o passo a passo: editar a implantação em uso → Nova versão; "Nova implantação" não vale). O erro do
  Assistente recebe o mesmo aviso (`gsVerAviso`). Resolve o caso "colei o Code.gs mas o app continua falando com
  o código antigo".
- **Revisão de velocidade, fase 2 (v430)** — (1) **Cache por versão e app offline**: `index.html` carrega
  `styles.css?v=<APP_VERSION>` e `app.js?v=<APP_VERSION>` (o `scripts/build_singlefile.py` alinha o número); o
  `sw.js` (`cache-v71`) guarda cópia: página, `version.json`, `data.json` e `limites.json` rede-primeiro com cópia
  de reserva; JS/CSS versionados cópia-primeiro (versão nova = endereço novo, baixado uma vez); catálogos `agrofit/`
  e imagens cópia-primeiro com atualização por trás. Sem internet o app abre do cache. (2) **Memória de cálculo por
  tela** (`memo` em `_M`): `estoqueEntradas`/`estoqueSaidas` por local, `maqTodas` (devolve cópia), `tanqueSaldo`,
  `maqCustos` por máquina, `finMovimentos`, `finBaixasDe` por índice de título, `navTelas` por módulo. (3) **Avisos**
  (`notifAtualiza`) rodam antes de zerar `_M` e usam `notifItensCache` (refaz só quando `_ovVer` muda — bump em
  `saveOverrides`, `saveRecom` e na puxada — ou a cada 30 s). (4) **Puxada grava uma vez**: `applyPulledData` segura
  `saveOverrides` (`_ovHold`) e grava no fim. (5) **Dados da planilha no IndexedDB** (`saveDataCache`/
  `loadDataCacheAsync`, com `localStorage` de reserva); ao abrir pela cópia, `dadosDaPlanilha=true` (o envio não
  puxa de novo antes). (6) Simulador redesenha no próximo quadro com memória; contagem física grava 0,5 s após a
  última tecla (`_contSaveT`).
- **Revisão de erros, fase 1 (v429)** — (1) **Contratos** sem NF-e configurada entrava num ciclo infinito de
  redesenho (a rota pedia a lista, recebia `null` e redesenhava) e congelava o app; agora só redesenha quando a lista
  chega (`_ctrCarregando`). (2) **Fechamento do Financeiro** quebrava: `pend` (lançamentos do extrato pendentes no
  período) não existia em `fechChecklist`. (3) **Data de hoje em UTC**: 19 usos de `toISOString().slice(0,10)` viraram
  `_hojeISO()` (depois das 21h gravava o dia seguinte em operação concluída, chuva, monitoramento, tarefas).
  (4) **Números pt-BR**: `numv` (preços de referência: "1.250,00" virava 1,25), `vozLer`, `invNum` e o cadastro de
  insumos (tiravam todos os pontos: "1234.5" virava 12345) agora usam `numBR`. (5) **Pull**: todos os `*ApplyPulled`
  calculam "havia coisa local pendente?" **antes** de mesclar o que chegou (antes, toda puxada com novidade virava
  pendente, reenviava o eco e mostrava "1 alteração" falsa). (6) **Pendências**: `_pendingInfo` percorre todos os
  `LOTE_TIPOS` (máquinas, OS, contagens, transferências, recomendações, misturas, bens…); `loteEnviar` devolve à fila
  o que falhou e, sem rede, tenta de novo em 30 s. (7) `syncPull` devolve `false` quando ocupado/sem URL (o portão
  mostrava "Sincronizado" sem puxar); `lsSet` nos `setItem` que ainda estavam sem proteção.
- **Painel da ficha da máquina (v428)** — a ficha (`maqFichaOpen`) abre com `maqFichaPainelHtml`: cartão de
  **patrimônio** (`maqPatrimonio`: data e valor de aquisição, residual, vida útil em anos e/ou horas, depreciação por
  ano e acumulada — linear por anos desde a aquisição quando há `vidaAnos`; senão pelas horas usadas sobre `vidaH` —,
  **valor imobilizado** = compra − acumulada, nunca abaixo do residual; sem valor de compra usa a avaliação do
  inventário), **custos e despesas na safra** com o **indicador** custos ÷ imobilizado, **consumo médio** e **custo por
  hora**, **horímetro** e **próxima manutenção** em destaque (marcador e faltam/vencida, fundo vermelho/amarelo), rosca de
  custos por tipo (combustível, peças, OS, depreciação, seguro, operador) e **calendário de OS** por mês
  (`maqOsCalendarioHtml`: abertas "há N d", concluídas, valor). Cadastro ganha **Data de aquisição** e **Vida útil
  (anos)** (`dataCompra`, `vidaAnos`, campos JSON da aba MÁQUINAS APP, sem mudança no Code.gs). O Assistente recebe o
  valor imobilizado por máquina.
- **Posição dos grãos (v427)** — tabela por cultura em sacas de 60 kg (`graosPosicao`/`graosPosicaoHtml`), antes de
  "Vendas da safra" em Resultados e, compacta, no Painel do Financeiro: **em estoque** (balança: colhido − saídas; sem
  balança, colhido informado em Resultados − entregue/faturado), **reservado** (saldo dos contratos da balança),
  **disponível** (estoque − reservado; negativo vira "faltam N"), **em produção** (talhões sem colhido: última
  estimativa de produtividade `prLista().scHa` do talhão, senão `prodHaOrc`), **a fixar** (saldo dos contratos sem
  preço), **vendido** (sacas contratadas ou faturadas, com o nº de contratos e o faturado) e **último preço** (última
  nota de venda por data; senão preço médio contratado `pesPrecoSc`; senão orçado da cultura). Valores do estoque e do
  disponível pelo mesmo preço. O Assistente recebe a tabela no resumo (`R.graos`).
- **Patrimônio e indicadores (v426)** — bloco novo no fim do Painel da safra (`patrimonioHtml`/`patrimonioCalc`):
  balanço em cinco caixas — **ativo circulante** (caixa = saldo das contas, a receber, estoque de insumos
  `estoqueValorTotal` = saldo × preço, grãos armazenados), **passivo circulante** (a pagar em aberto com vencimento
  em até 12 meses), **ativo não circulante** (máquinas pelo valor atual do inventário `m.inv.valorAtual`, terra,
  benfeitorias, veículos, outros), **passivo não circulante** (a pagar após 12 meses + dívidas fora do Financeiro) e
  **patrimônio líquido**. Velocímetro `svgGauge` do grau de endividamento (passivo ÷ ativo) e indicadores: liquidez
  corrente (AC ÷ PC), capacidade de pagamento (EBITDA da safra ÷ dívida), solvência (PL ÷ ativo) e EBITDA da safra
  (margem + impostos + financeiro das premissas da DRE; realizado quando há colhido, senão orçado). Caixa, a receber e
  a pagar só com acesso ao Financeiro; o bloco diz o que falta. **Cadastro de Bens** (botão 🏛️ Bens, `bensOpen`):
  nome, tipo (`BENS_TIPOS`: terra, benfeitoria, grãos armazenados, veículo, outro, dívida de longo prazo fora do
  Financeiro), valor, data da avaliação, obs; `OV.bens` → aba **BENS APP** (`__bens`, `bens_app`, `bensApplyPulled`).
  O Assistente recebe o balanço no resumo (`R.patrimonio`).
- **Assistente 💬 (v425)** — botão na barra de cima (`#ast-btn`, `astAbrir`) abre a folha `.ast-sheet`: saudação,
  até 6 perguntas prontas (`AST_PERGUNTAS`, filtradas por `podeTela`), conversa em bolhas e caixa de texto (Enter
  envia). `astResumo()` monta um JSON só com o que o usuário pode ver: financeiro (a pagar em aberto, vencidos, até o
  fim do mês, próximos 30 dias, a receber, saldo das contas, painel 12 meses), câmbio guardado, resultados (totais e
  por cultura, custos por categoria), estoque (maiores em valor, zerados com uso, negativos), campo (avisos: atrasadas,
  7 dias, conferir), máquinas (tanque, por máquina, preventivas vencidas, OS abertas) e chuva do mês. `astPerguntar`
  manda `__assistenteIa {pergunta, historico (4 últimas), resumo}`; a resposta (`astFmt`: **negrito**, "- " vira lista,
  "Fonte:" em cinza) fica só na memória do aparelho. Sem Web App, aviso e envio desligado.
- **Painel do Financeiro (v424)** — aba **📊 Painel** no Financeiro (`FIN_UI.view='painel'`, `finPainelHtml`).
  `finPainelCalc()` com período `FIN_UI.pnPer` (12 meses · este ano · tudo, pela data de emissão): cartões Compras /
  Vendas / Dívida em aberto / A receber; roscas (`finPainelRosca`, `svgDonutMulti`) de **compras por fornecedor**
  (títulos a pagar, fora financiamento/adiantamento/impostos), **vendas por cliente** (notas de venda `DATA.vendas`
  por comprador; sem notas, títulos a receber), **endividamento** (a pagar em aberto hoje: fornecedores × instituições
  financeiras [categoria Financiamento] × impostos) e **compras por categoria**; barras de **receitas × custos e
  despesas** dos últimos 12 meses pelas baixas (`finMovimentos`); cartão **Câmbio** (`finCambioHtml`/`cambioAtualizar`:
  PTAX do Banco Central para dólar e euro, com AwesomeAPI de reserva; guardado por dia em `planejamento_cambio`;
  sem resposta, aviso amigável). Respeita o filtro de produtor (`FIN_UI.prod`).
- **Áudios do WhatsApp transcritos (v423)** — em Importar do WhatsApp, o arquivo pode ser o **.zip** de "Exportar
  conversa → Incluir mídia" (ou o .txt, ou só os .opus). `zipLer` abre o zip no aparelho com `DecompressionStream`
  (sem biblioteca); `waArquivos` separa texto e áudios; `waImportArquivos` casa cada "(arquivo anexado)" /
  "<anexado: …>" (`waAudioNome`) com o áudio e cria linhas pendentes (`waAudioItem`, 🎙️). `waAudiosProcessar`
  manda um áudio por vez ao Apps Script (`__vozAudio`: nome, mime, base64, máquinas) → volta a transcrição e os
  campos; a linha passa por `waInterpreta` (frase livre) + `waMergeCampos`. Áudio solto sem .txt ganha a data pelo
  nome (`waAudioData`). Sem Web App as linhas ficam "configure a sincronização"; sem fala, "não transcrito". Na
  frase livre os números de litros/horímetro vêm do interpretador da voz quando não há rótulo "Litros:"/"Horímetro:".
  A obs do registro guarda a transcrição.
- **QR, WhatsApp e voz juntos (v422)** — a etiqueta "app" (`maqQrSvg`) passa a ser o **link do app**
  (`appLinkVoz`: `…/#/voz/<id>`): a câmera comum do celular abre o app já na folha 🎤 com a máquina da etiqueta
  (rota `#/voz/<id>` em `_route` → `#/frota` + `vozAbrir(id)`); o leitor interno (`maqDoQr`) entende o link e a
  etiqueta antiga `MAQ:<id>`. Na folha de voz: faixa `.voz-maqpre` com a máquina da etiqueta (vale mais que o
  palpite do texto) e botão **📷 Etiqueta** (`vozQrAbrir` → `qrScanAbrir(onMaq)`, com foto `#voz-qr` sem câmera).
  **Importar do WhatsApp**: mensagem fora do modelo passa pelo interpretador da voz (`vozLocal` dentro de
  `waInterpreta`, rótulo "frase livre"; "horímetro" numa frase de quebra não vira abastecimento); botão
  **🤖 IA nas dúvidas** (`waImportIa`, reusa `__vozIa`) completa máquina/horímetro/litros das linhas incompletas;
  `waJaCalc` marca **"já lançado no app"** o que bate com máquina + dia + horímetro (+ litros), para a mensagem
  compartilhada pelo 🎤 não entrar duas vezes. O texto padronizado da voz traz `Litros:` (a importação lê de volta).
- **Lançar por voz (v421)** — botão **🎤 Falar** na barra da Frota (`vozAbrir`). O operador fala (Web Speech API,
  `vozOuvir`, pt-BR) ou digita a frase ("abasteci o Magnum 340 com 180 litros, horímetro 3520"). `vozEntender`
  interpreta no aparelho (`vozLocal`: tipo abastecimento/quebra, máquina por `vozMaqMatch`, horímetro, litros,
  combustível, origem, valor, defeito; números por extenso via `vozNumeros`). Se faltar máquina ou tipo e houver
  Web App configurado, manda `__vozIa` para a IA completar (`vozIa`). O cartão mostra os campos para conferir e um
  texto padronizado (`vozTextoPadrao`, com `_[m:id]_`); **Gravar** salva pelo `abastGravar`/`osGravar` normais
  (obs "lançado por voz") e **Gravar e compartilhar** manda o texto pelo WhatsApp/compartilhar do celular.
- **Fatia única de máquinas na rosca (v420)** — em `custosCategoriaCalc` as partes viram detalhe dentro da fatia
  (`det`): no orçado, **Máquinas** = itens do plano (classe MÁQUINAS) + custo-hora; no realizado, **Máquinas** =
  itens baixados + combustível (abastecimentos) + manutenção (peças e OS). A legenda mostra as partes ao lado do %.
- **Calendário financeiro (v419)** — aba **📅 Calendário** no Financeiro (`FIN_UI.view='cal'`, `finCalHtml`).
  `finCalDados(mes)`: por dia, a pagar / a receber (títulos em aberto pelo vencimento, saldo), pago / recebido
  (baixas pela data) e vencido. Grade do mês (domingo primeiro) com saída em vermelho e entrada em verde (✓ quando é
  só realizado; célula rosa quando há vencido; hoje e dia escolhido destacados; formato curto no celular), semana do
  dia escolhido com setas, lista dos lançamentos do dia com **Baixar** e ✎ (ações já existentes), **saldo das contas**
  (`finContasSaldo`: saldo inicial + baixas desde a data do saldo) e **resumo do mês** (pago, recebido, a pagar,
  a receber, vencido, lançamentos). Navegação `finCalNav` (‹ › Hoje) e `finCalDia`. Respeita o filtro por produtor.
- **Comparativo entre safras (v418)** — bloco no Painel da safra. **📸 Fechar safra** guarda a foto dos números de
  agora (`safraFoto`: área, produção em sc, receita, custos, lucro e o mesmo por cultura); fechar de novo substitui.
  **➕ Registrar safra anterior** abre uma janelinha para digitar totais (e culturas, opcional) de safras que não
  estavam no app (`safraManualOpen/Salvar`, origem `manual`, editável pelo ✎). Os fechamentos ficam em `OV.safraFecho`
  e sincronizam pela aba **FECHAMENTOS SAFRA** (tipo `__safraFecho`, chave `safras_app`, merge por `_u`, `del` = apagado;
  pacotes planejamento e admin). Comparativo: seletor da safra de referência (`RES_UI.cmp`; padrão a última que não é a
  atual), 6 cartões passada → atual com seta e diferença (produtividade, receita/ha, custos/ha, lucro/ha, margem,
  área), barras receita/custos/lucro por ha de todas as safras e tabela por cultura casando pela chave da cultura.
  A atual usa as linhas do painel (entra na simulação, se ligada). **Precisa do Code.gs v418 publicado.**
- **Modo simulador no Painel da safra (v417)** — botão **🧪 Simular** no cabeçalho do painel abre uma barra com três
  controles (barra deslizante + caixa, sincronizadas): preço de venda (R$/sc), produtividade (sc/ha) e variação de
  custos (%). `simRows(RC)` recalcula as linhas: preço e produtividade escalam todas as culturas na mesma proporção
  (fator = valor escolhido ÷ atual; igual ao atual arredondado = fator 1), custos variam em % e impostos/financeiro
  seguem a nova receita. Os cartões ganham a linha **"sem simulação"** com o desvio; painel com borda âmbar e selo.
  Redesenho ao vivo só do corpo (`.ps-body`, `painelSafraBody`) para a barra não perder o foco; "Voltar ao atual"
  e "Sair da simulação". Nada é gravado (`RES_UI.sim`, só na memória). A rosca de categorias continua pelo valor
  real/orçado.
- **Fluxo de caixa (v416)** — aba nova **📈 Fluxo de caixa** no Financeiro (`FIN_UI.view='fluxo'`, `finFluxoHtml`).
  `finFluxoCalc`: 13 meses a partir de 2 meses antes do atual; **realizado** = baixas (`finMovimentos`, entradas dos
  títulos a receber e saídas dos a pagar); **previsto** = saldo dos títulos em aberto no mês do vencimento (vencidos e
  sem data caem no mês atual; além da janela, no último mês); **saldo inicial** = saldo inicial das contas ativas mais
  as baixas até o começo da janela; saldo acumulado mês a mês. Cartões Saldo inicial, Entradas, Saídas, Saldo final,
  Vencidos a receber, Vencidos a pagar e Saldo de vencidos. Gráfico `svgFluxo` (barras de entradas e saídas, cheias =
  realizado e claras = previsto, mês atual destacado, linha do saldo). Tabela mensal escondida atrás de "Ver mais"
  (`finFluxoMais`). Contratos de venda com saldo a entregar aparecem como "a receber sem data". Respeita o filtro
  por produtor da tela.
- **Custos e despesas por categoria (v415)** — bloco novo dentro do Painel da safra, com rosca de várias fatias
  (`svgDonutMulti`) e legenda (R$, % e R$/ha; até 9 categorias + "Outros"). Chave **Orçado / Realizado**
  (`RES_UI.cat`, `resCatModo`). `custosCategoriaCalc`: orçado = itens do plano por classe (classe MÁQUINAS vira
  "Máquinas (itens do plano)") + máquinas (custo-hora) + arrendamento + estrutura + impostos e financeiro da DRE
  (fecha com os custos orçados do painel); realizado = baixas a custo médio por classe + combustível (abastecimentos)
  e manutenção (peças e OS) das máquinas + títulos **pagos** do Financeiro por categoria, excluindo categorias de
  insumo, combustível, manutenção, venda de grãos e adiantamento (já contados ou não são custo) e cancelados.
  O gráfico de rentabilidade passou a rolar de lado no celular em vez de encolher.
- **Painel da safra (v414)** — topo de **Resultados**, inspirado nos painéis de gestão agrícola: cartões Receita
  estimada, Custos e despesas e Lucro com **R$ · R$/ha · R$/sc** e a linha "orçado" com o desvio em %; **Margem** em
  rosca (`svgDonut`, SVG puro) com a orçada; mini-cartões Área, Produção (sc60), Produtividade, Ponto de equilíbrio
  (custo ÷ preço ÷ área, com margem de segurança), Plantio e Colheita (início → fim e duração, pelas datas do Campo);
  **Maior e menor resultado** por talhão (R$/ha e % vs média) e gráfico de barras **Rentabilidade por talhão**
  (`svgBarrasTal`: receita, custos e lucro por ha, 14 melhores). A conta saiu para `resultadosCalc()` (tabela e
  painel usam a mesma); os 4 KPIs antigos foram absorvidos pelos cartões. R$/sc e ponto de equilíbrio só para
  culturas em sacas; a unidade "%" (braquiária) não entra na produção.
- **Custo dentro e fora do plano (v413, fase 2 da origem)** — painel novo em **Relatórios** (`origemCustoHtml`):
  por talhão, **Orçado** (`custoTalhao`: doses planejadas × área × preço de referência), valor das recomendações
  por origem e **Fora do plano** = complementar + repasse + corretiva + avulsa, com % do orçado (linha vermelha acima
  de 10%). `recomCustoDe(r)`: aprovada vale pela quantidade do retorno a custo médio; enviada/rascunho pela dose × área
  a preço de referência (comprometido). TS não entra. Indicadores no topo, selos com o total de cada origem fora do
  plano, toque no talhão abre a lista das recomendações fora do plano com link para a tela Recomendação
  (`REL_ORIG_ABERTO`, `relOrigToggle`).
- **Origem da recomendação (v412)** — cada recomendação diz de onde nasceu: `origem` ∈ 📋 **plan** (de uma operação
  do planejamento), ➕ **compl** (complementar a outra já enviada/aprovada da mesma operação), 🔁 **repasse**, 🐛
  **corretiva**, ✍️ **avulsa**; TS continua tipo próprio. Campos `origemRef` (id da recomendação relacionada) e
  `origemObs` (motivo). `recomCreate` marca sozinho: da operação → plan, ou **compl** se a operação já tem recomendação
  não-rascunho (`recomOrigemAnterior`); em branco → avulsa. Antigas ganham a origem em `recomNorm` pela operação.
  No cartão: etiqueta ao lado do status (`recomOrigemTag`) e, até aprovar, a linha **Origem** com chips, seletor da
  recomendação relacionada (compl/repasse) e Motivo (`recomOrigemEdHtml`/`recomOrigemSet`). Na lista: chips de filtro
  por origem com contagem (`RECOM_UI.o`), quando há mais de uma. No PDF (simples e completo): campo Origem no
  cabeçalho. Viaja na aba RECOMENDAÇÕES APP sem mudança no Code.gs.
- **PDF das transferências sai no celular (v411)** — o relatório e as ordens usavam a impressão do navegador
  (`printDoc`), que no app instalado no celular não abre. Agora passam pelo gerador do próprio app, como o PDF da
  recomendação: `pdfArquivoPaginas(paginas)` (html2canvas + jsPDF, **uma página por ordem**) e `pdfDocumento(paginas,
  nome, titulo)`, que mostra a janelinha "PDF pronto" com Enviar (WhatsApp) / Baixar / Abrir / Imprimir
  (`pdfPronto` com `opts.doc`: texto genérico, sem falar em link de baixa). Sem internet para baixar o gerador, cai
  na impressão como antes. Nomes: `Transferencias_<período>.pdf`, `Ordens_transferencia_<período>.pdf`,
  `Ordem_transferencia_OT-….pdf`.
- **Transferências sem valores (v410)** — a ordem de transferência passa a mostrar só volume: caixa **Volume**
  (soma, com a unidade quando é única; "unidades mistas" quando não), colunas Quantidade · Un · Conferido · Lote/validade
  e total em volume; sem custo nem R$. No relatório em lista os valores (custo médio) só aparecem marcando a caixinha
  **"mostrar valores"** na janelinha (desligada por padrão).
- **Ordem de transferência (v409)** — um documento por transferência, no padrão da solicitação de cotação:
  nº `OT-aammdd-xxxx` (`transfNumero`), origem → destino, itens com princípio ativo, custo e valor, coluna "Conferido"
  em branco, campos Veículo/placa, Motorista, Saída, Chegada, Lotes/validade, Observações e assinaturas Entregue por /
  Transportador / Recebido por (`transfOrdemHtml`). Sai pelo botão **🧾** de cada transferência na lista
  (`transfOrdemPrint`) ou pela janelinha do 🖨 PDF escolhendo **Formato: Ordem de transferência (uma por página)**.
- **PDF das transferências entre fazendas (v408)** — no painel "🔁 Transferências entre fazendas" (tela Estoque) o
  botão **🖨 PDF** abre uma janelinha (`transfPdfOpen`) com período (já vem da 1ª à última), sentido, produto,
  "incluir pendentes" e "linhas de assinatura". `transfPdfGerar` monta o relatório com `printDoc`: cabeçalho,
  indicadores (transferências, itens, valor pelo custo médio), tabela # · data · origem → destino · produto · qtd ·
  custo · valor · quem/obs · situação (mais antiga primeiro, linha divisória entre transferências), **resumo por
  produto** (Água Viva → Espora, Espora → Água Viva, líquido) e assinaturas Entregue por / Recebido por.
- **Demanda no celular: rótulo certo e conta explicada (v407)** — o cabeçalho dos cartões dizia "Demanda" em cima
  de um número que é o **A comprar** (CSS pegava o 2º `th`; agora pega o 6º). Com o cartão aberto aparecem as linhas
  **Já aplicado** (baixas já feitas), **Falta aplicar** (demanda − aplicado) e **Conta**: "(demanda − aplicado) −
  estoque − pedido − a caminho = a comprar" (`td.sm-only`, só no celular; no computador o título da célula Estoque
  já explicava).
- **Publicar preços puxa a planilha e religa a fórmula VALOR (v406)** — depois de `publicarPlanejamento` o app chama
  `syncPull({force:true})`, então Cotação/Demanda/DRE mostram o preço novo sem passar por Sincronizar → Atualizar. O
  Code.gs devolve `religados`: quantas células VALOR do PORTIFÓLIO estavam digitadas à mão (produtos publicados) e
  voltaram a ser fórmula de busca na aba PREÇOS; o toast informa. Precisa do Code.gs v406 publicado.
- **Cotação avisa quando o módulo Preços tem outro valor (v405)** — o "Preço ref." da Cotação vem da planilha
  (PORTIFÓLIO → aba PREÇOS, preenchida por **Publicar preços**), não direto do módulo Preços. Agora, quando o preço
  à vista do módulo Preços é diferente do que veio da planilha (`precoModuloDe`/`precoDifere`), a célula mostra
  "Preços: R$ x · publicar", a barra ganha o selo "⚠️ N preço(s) diferente(s) do módulo Preços" e um botão
  **$ Abrir Preços**. O texto "edite o Preço ref. aqui" (não existia edição ali) foi trocado pela explicação certa.
- **↩ Reabrir a contagem fechada ao alcance (v404)** — o botão existia só no rodapé da contagem, depois de todos os
  produtos. Agora aparece também no **cabeçalho** da contagem fechada, dentro da janelinha **Dados da contagem** e
  na **lista** (↩ nas fechadas). `contReabrir` fecha a janelinha se estiver aberta e leva para a contagem já reaberta.
- **Contagem física: editar dados, excluir e apagar item (v403)** — na lista de contagens cada linha ganha
  **Abrir · ✏️ · 🗑** (`.ct-acts`): o lápis abre a janelinha **Dados da contagem** (`contEditarOpen`) para corrigir
  data, estoque, quem contou e observação (`contEditarSalvar`; o estoque só muda com a contagem aberta — fechada
  mostra a dica de reabrir); a lixeira exclui direto da lista (`contExcluir` agora redesenha a lista quando já está
  nela). Dentro da contagem, o mesmo botão **✏️ Editar dados** fica no cabeçalho e cada produto contado ganha um
  **✕** dentro da caixa da quantidade (`contItemLimpar`): apaga o contado daquele produto, que volta a "não contado"
  (o ✕ só aparece com a contagem aberta). Tudo marca `_u` e sobe pelo lote `__contagem`.
- **Reta do rumo liga/desliga + marcar A e B no mapa (v402)** — na janelinha do rumo: caixinha **"mostrar a reta do
  rumo no desenho (PDF e prévia)"** (`rsReta`, padrão ligada; desligada, o desenho sai só com o contorno); botão
  **🗺️ Marcar A e B no mapa** abre o mapa do talhão com satélite (`rastroMapaOpen`, Leaflet como nos experimentos):
  1º toque = A, 2º = B, 3º recomeça; mostra rumo A→B e distância; **Trocar A↔B**, **Limpar**, **Usar estes pontos**
  (grava `rsA`/`rsB`, o rumo passa a ser calculado de A para B). Aviso quando o ponto A digitado está longe do
  talhão (mais de 1,5× a diagonal). Só o A informado: o rumo é sugerido, mas o A continua o da pessoa.
- **Recomendações compartilhadas entre aparelhos (v401)** — as recomendações de aplicação deixam de ficar só no aparelho
  que as criou: sincronizam pela aba **RECOMENDAÇÕES APP** (KEY|JSON, como as máquinas). Cada registro ganha o
  carimbo `_u`, que só muda quando o conteúdo muda (hash `_h` em `saveRecom`); o lote manda o tipo `__recom`
  (`recomMap`/`recomSig`) e o puxar aplica `recom_app` (`recomApplyPulled`: mais novo vence) **antes** dos retornos,
  para o retorno do operador casar com a recomendação em qualquer celular. Exclusão vira marca em `RECOM.lixo`
  (`recomApagar`), que também sobe como `del` e impede a recomendação de voltar do outro aparelho; marcas com mais de
  90 dias saem. O rodapé da lista avisa "Compartilhadas pela planilha" quando a aba existe (`recomServerOk`).
  Precisa do `Code.gs` v401 (Nova versão).
- **Botões da janelinha da operação no quadro (v400)** — o rodapé da janelinha que abre ao tocar numa operação
  (quadro/linha do tempo do Campo) tinha "Recuar/Avançar" e dois links soltos que quebravam linha. Agora: dois botões
  grandes lado a lado, **🧑‍🌾 Abrir aplicação** (principal) e **📋 Planejamento**, e abaixo a linha "Ordem no quadro" com
  ‹ Recuar / Avançar › (`.oq-pop-go`, `.oq-pop-ord`).
- **Contorno em várias partes não é mais cortado (v399)** — quando o contorno tem mais de uma parte e a primeira era a
  menor, o desenho do PDF enquadrava só ela e o resto saía cortado. Agora `limitesAll` passa a parte **maior** para o
  primeiro anel (`limNorm`, memorizado), `limBbox` e o enquadramento de `rastroSvg` consideram todos os anéis, e a
  bússola/centro ficam na parte maior.
- **Botão "📐 Rumo" também na tela Campo (v398)** — o cartão da operação (ao lado de "📲 Enviar recomendação por
  WhatsApp" e "🖨 PDF") ganhou o botão 📐 Rumo, que abre a mesma janelinha ligada à recomendação daquela operação
  (`recomFromCampoOp` cria a recomendação se ainda não existir). O botão mostra o rumo atual (asterisco = sugerido).
- **Botão "📐 Rumo" no cartão da recomendação (v397)** — a seção Rastro ficava escondida no fim do cartão expandido.
  Agora o cartão traz o botão **📐 Rumo 000°** (com * quando é o rumo sugerido) ao lado de 🖨 PDF; ele abre uma
  janelinha (`rastroSheetOpen`) só com tipo, ponto A, ponto B, rumo, largura, fundo de satélite e o desenho. Mudar
  qualquer campo, usar GPS/Sugerir/Limpar ou o fundo chegar redesenha a janelinha (`rastroSheetRefresh`). O resumo do
  cartão encolhido também mostra "📐 rumo 000° (sugerido)".
- **Rumo visível em talhão redondo (v396)** — num pivô o "lado mais comprido" era um pedacinho de arco (≈90 m) e a
  seta ficava escondida sob o A. Agora, quando o maior lado reto é menor que 30 % da diagonal do talhão, o rumo
  sugerido passa a ser **000° (norte) pelo centro**, com A na borda sul (`limRumoSugerido` devolve `redondo:true`). E a
  reta do rumo no desenho sempre **atravessa o talhão**: começa na borda atrás de A (rumo oposto) e vai até a borda da
  frente, com a seta na ponta — vale também para A no meio do talhão.
- **Contorno sem talhão por fazenda + vincular (v395)** — no Mapa, um contorno cujo código de talhão não existe na
  planilha ("sem talhão") só aparece na fazenda escolhida se estiver dentro da área dos limites dela (30 % de folga);
  antes aparecia nas duas fazendas e puxava o enquadramento. Em "Todas as fazendas" continuam todos. Na lista
  Mapa → Limites e na ficha do contorno sem talhão há agora **"vincular a…"**: escolhe um talhão da planilha e o contorno
  passa para ele (`limVincular`; o antigo é removido; sincroniza pela LIMITES APP).
- **Mapa enquadra os limites da fazenda (v394)** — o enquadramento passou a ser feito pelos contornos dos talhões da
  fazenda escolhida; pontos de monitoramento e anotações só entram se estiverem a até ~30 % de folga desses contornos.
  Anotações feitas longe (cidade, estrada) não abrem mais o zoom até os talhões virarem pontinhos. Sem contorno na
  fazenda, o enquadramento volta a usar os pontos.
- **Rastro na recomendação enviada + Mapa sem puxar para o GPS (v393)** — a seção **Rastro de aplicação** (rumo, ponto A,
  largura, fundo de satélite) passou a aparecer também na recomendação já **enviada** ou em retorno (antes só no
  rascunho), sem liberar a edição dos produtos; na aprovada continua escondida. No **Mapa**, quando a tela é redesenhada
  (trocar de fazenda, voltar à tela) o acompanhamento do GPS só marca a posição (`geoSeguir(true, true)` →
  `MAPA_GEO.soMarcar`), e o enquadramento fica nos limites da fazenda escolhida; centralizar no GPS só pelo botão 📍.
- **Fundo de satélite no desenho do talhão (v392)** — a miniatura do PDF e a prévia da recomendação passam a vir com a
  imagem de satélite por baixo do contorno (a mesma do Mapa: Esri World Imagery). O app baixa os quadros que cobrem o
  talhão com 8 % de folga, monta num canvas (até ~1.400 px, JPEG) e embute no SVG (`rastroFundoPrep`, `rastroFundo`,
  `mercPx`; cache em memória por talhão). Com fundo, o desenho usa a projeção do mapa (Web Mercator), contorno amarelo
  com sombra, barra de escala corrigida e crédito da imagem. Sem internet ou se os quadros falharem, volta ao desenho
  verde (a falha fica memorizada por 1 min). O PDF espera no máximo 7 s pelo fundo. Caixinha "fundo de satélite" na
  seção Rastro de aplicação liga/desliga (`planejamento_rastro_sat`).
- **Limites dos talhões importados + polígono com furo (v391)** — `app/limites.json` passou a trazer o contorno de 16
  talhões (antes só a ÁREA 1): ESTEVÃO, ÁREA 2, ÁREA 2 B, ÁREA 3, CAPOEIRINHA, RONCADOR, BARRO BRANCO, P200 e P120 vieram
  dos shapefiles do Drive (amostragem de solo 2022/2025) e os pivôs P 01 a P 06 da Espora vieram do KMZ do projeto de
  irrigação (círculos casados pela área). ÁREA 2 e ÁREA 3 são polígonos **com furo** (o P200 e o P120 ficam dentro
  deles): `limAreaHa` desconta o furo, `limContem`/`talhaoNaPosicao` não consideram "dentro" quem está no furo (e, em
  sobreposição, fica o talhão menor) e o desenho do PDF usa um `path` com `fill-rule="evenodd"`. CAPOEIRINHA e RONCADOR
  usam contorno de 2022, menor que a área atual: conferir e reimportar quando houver arquivo novo. T01 e T02 seguem sem
  contorno.
- **Rastro de aplicação no PDF: limite do talhão, linha AB e bússola (v389, ajuste v390)** — o PDF da recomendação (simples e
  completo) traz, no cabeçalho de identificação, uma **miniatura do talhão** (contorno importado em Mapa → Limites,
  norte para cima) e, como texto junto dos outros dados, as coordenadas e o rumo. **Terrestre:** o ponto A e a seta do
  rumo na miniatura; nos dados, "Ponto A (lat, long)" e "Rumo A + direção · NV" em graus do norte verdadeiro, para
  digitar no monitor John Deere. Dá para informar A + B (o rumo é calculado), A + rumo ou só o rumo; sem nada
  informado o app sugere o rumo pelo lado mais comprido do talhão (marcado "sugerido"). **Aérea** (máquina do grupo
  Avião agrícola ou tipo escolhido à mão): a bússola desenhada dentro do talhão com a seta cheia do rumo e a tracejada
  da volta; nos dados, "Rumo aéreo · NV" e "Rumo de volta". Na recomendação em edição há a seção **Rastro de
  aplicação** (tipo, pontos, rumo, largura, botões 📍 Meu GPS → ponto A e 📐 Sugerir pelo talhão, prévia do desenho).
  A mensagem de WhatsApp leva A, B, rumo e o link do ponto A; uma recomendação nova herda o rastro da última do mesmo
  talhão. Funções `geoAz/geoDist/geoDest/geoProj`, `limRumoSugerido`, `rastroBorda`, `rastroModo`, `rastroCalc`,
  `rastroSvg`, `bussolaSvg`, `rastroPdfHtml`, `rastroWaTxt`, `rastroSecHtml`; campos novos `rsModo/rsA/rsB/rsRumo/rsLarg`
  na recomendação (sobem com ela, sem mudança no Code.gs).
- **Frota no celular na mesma linha do Estoque (v388)** — em telas até 640 px os cartões grandes dão lugar a
  **cartões compactos** (`.fr-card`): nome, grupo, linha com uso na safra / litros / consumo / custo por hora ou km,
  a leitura do horímetro ou odômetro grande à direita e a borda na cor do estado (verde com registro, âmbar aviso,
  vermelho preventiva vencida ou OS parada, cinza sem registro); embaixo, o 1º alerta ou a próxima preventiva.
  Tocar abre a ficha (`maqFicha`), que já tem Abastecer, Nova OS, PDF e Cadastro. Barra: busca + **➕ Lançar**
  (abastecimento, OS, checklist, cadastro, relatório, etiquetas), chip "⚠️ só com alerta" e os grupos numa linha
  deslizante; bloco fixo no topo (`.es-top`). `FROTA_UI` + `filterFrota` filtram cartões compactos e grandes. No
  computador os cartões grandes continuam, com a mesma barra.
- **Recomendação de talhão apagado não compromete mais; excluir pelo extrato (v387)** — recomendações cujo talhão
  não existe mais (`recomOrfa`: apagado ou renomeado) ficavam invisíveis na tela Recomendações (que filtra pela
  fazenda do talhão) mas continuavam contando em `recomComprometido`. Agora são ignoradas no comprometido, aparecem
  no extrato marcadas "⚠️ talhão apagado" com a quantidade riscada, e cada linha da seção "Em recomendações" ganha
  uma lixeira (`extRecomDel`) que exclui a recomendação deste aparelho (sem mexer no estoque) e reabre o extrato.
- **Extrato: de onde vem o "em recomendações" (v386)** — o extrato do produto ganha a seção "📋 Em recomendações",
  com cada recomendação **enviada** ou com **retorno** (ainda sem baixa) que compromete o produto: data, talhão
  (link que fecha o extrato e abre `#/recomendacao/<talhão>`, `extIrRecom`), nome/alvo, situação e a quantidade
  (dose × área, ou × ha do item). O total bate com o chip "N em recomendações" do cartão (`recomComprometido`).
- **Tela Estoque mais fácil no celular (v385)** — em telas até 640 px (`estMobile`) a tabela dá lugar a **cartões**:
  nome, classe, saldo grande com a unidade e uma cor (verde tem, âmbar "vai faltar" quando as recomendações enviadas
  comprometem mais que o saldo, cinza sem estoque, vermelho negativo), e embaixo os saldos por fazenda, o custo médio
  e o pedido. Ordem por saldo; "só com movimento" ligado por padrão. Tocar abre o **extrato**, que ganhou os acertos
  (estoque inicial, custo inicial, em pedido) e os atalhos Movimento avulso / Transferir. A barra virou busca +
  botão **➕ Lançar** (menu: entrada por nota, movimento avulso, transferência, contagem, renomear, PDF), filtros
  numa linha (saldo, só com movimento, Unificado / fazendas) e as classes numa linha deslizante; o bloco fica fixo
  no topo ao rolar. No computador a tabela continua, com o mesmo menu. `filterEstoque` filtra linhas e cartões.
- **Movimentos avulsos de estoque (v384)** — na tela Estoque, botão "↔ Movimento avulso" e painel "Movimentos
  avulsos" (com as pendências de empréstimo em cima). Tipos (`MOVAV_TIPOS`): empréstimo recebido (entra, fica "a
  devolver"), empréstimo cedido (sai, fica "a receber"), devolução enviada/recebida (ligada ao empréstimo por `ref`;
  pode ser em partes), venda a terceiro (sai; valor anotado), compra sem nota (entra pelo valor pago), outra
  entrada/saída. Cada um vira **1 linha no razão** (ENTRADA/SAÍDA, ORIGEM "tipo · pessoa [#mv:id]", LOCAL, custo
  médio ou valor ÷ qtd) pelo payload `__movAvulso` (mapa, merge pelo `_u`) e um registro na aba **MOVIMENTOS APP**
  (`movimentos_app` no puxar), que todos os aparelhos recebem. Saldo por fazenda e unificado consideram os
  pendentes (`movAvAjuste`), o extrato do produto mostra as linhas, "desfazer" apaga do razão (empréstimo com
  devoluções ligadas não pode ser desfeito antes delas). Code.gs v384 (`writeMovAvulsos_`).
- **Máquinas: medidor por horas ou por quilômetros (v383)** — cada máquina tem um **medidor** (`m.medidor`:
  `'h'` horímetro, `'km'` odômetro, vazio = automático pelo grupo: Caminhão, Caminhonete, veículo, carro, pick-up,
  utilitário, moto, van, ônibus → km; `MAQ_KM_RX`). O número gravado não muda (`hor`, `horIni`, `cadaH/ultH`); mudam
  rótulo, unidade e consumo: `maqMedI(m)` dá nome/unidade, `consTxt(m, L/un)` mostra **km/L** no veículo e **L/h**
  nas máquinas, `consRuim` compara com o planejado do jeito certo (km/L abaixo × L/h acima). Vale no Abastecimento
  (rótulo, lista, aviso ao salvar), Frota e ficha (odômetro, km rodados na safra, custo por km, gráfico em km/L),
  preventivas (a cada N km, faltam N km), OS e checklist, relatórios em PDF (frota separa horas e km rodados), mensagem
  do WhatsApp da etiqueta ("🛣 Km:" e "Odômetro anterior") e importação ("Km:", "Odômetro:", "quilômetros").
  Cadastro: campo "Medidor" (automático / horas / quilômetros); rótulos de horímetro inicial, consumo esperado,
  custo planejado, vida útil e uso por mês seguem o medidor. Sobe pela sincronização do cadastro (`__maqCad`).
- **Bula: catálogo MAPA avisa produto ausente; leitura pela IA enxuta e com plano B (v382)** — "Buscar no
  catálogo MAPA" continua listando os produtos parecidos, mas, quando o nome em si não está nos dados abertos
  (ex.: Cletodim 240 EC Brilliance, registro mais novo que o CSV do MAPA), avisa com a data dos dados e sugere usar um
  igual (mesmo ativo, concentração e formulação) ou ler a bula com a IA. A leitura (`bulaIaLer`) mostra `r.aviso`
  do Code.gs ("bula extensa…"). Code.gs v382: pede alvos só pelo nome comum (até 15 por cultura, sem nome
  científico), repara JSON cortado (`_jsonRepara_`) e, se ainda falhar, refaz a leitura só com a ficha e as doses
  das principais culturas; erros da API vêm com a mensagem real.
- **Painel "Recomendação de aplicação" não fecha mais a cada toque; máquina não volta para a antiga (v381)** —
  os painéis `details.camp-app` (aplicação, TS e plantio) ganham `data-key` e o conjunto `campoAppOpen` (como
  `campoOpen`): qualquer botão que re-renderiza a tela (insumo extra, complementar, finalizar etc.) mantém o painel
  como estava. Ao trocar a máquina no Campo, a recomendação já enviada da operação passa a acompanhar
  (`x.maquina`), porque `opMaqCampo` prefere a máquina da recomendação enviada e a tela voltava a mostrar a antiga.
- **Análise de mistura no cartão da operação (v380)** — na Operação de Campo, dentro de "Recomendação de
  aplicação", logo abaixo do quadro "Na calda" e antes do botão de WhatsApp, entra a mesma barra da recomendação:
  "🧪 Analisar mistura" + chip de risco pelas regras (e o da IA, se houver). O painel é o mesmo (`misturaHtml`) sobre
  um objeto montado da operação (`mistAlvo('op:<key>')`: itens na ordem do quadro). "Aplicar esta ordem" grava
  `r.app.ordem` da operação (o quadro "Na calda", o WhatsApp e o PDF acompanham). "Pedir parecer da IA" guarda o
  parecer em `rl.mist` (sincroniza com a operação) e `recomFromCampoOp` leva esse parecer para a recomendação, então o
  WhatsApp/PDF já saem com o bloco "Compatibilidade da calda" preenchido pela IA. Nada bloqueia o envio.
- **Mensagem do WhatsApp das máquinas curta (v378)** — o QR da etiqueta WhatsApp abre agora só:
  "⛽ *ABASTECIMENTO* _[m:id]_ / 🚜 *máquina* / 🕐 Horímetro anterior: 1.250,5 h / (linha em branco) /
  ⏱ Horas: / (linha em branco) / ⛽ Volume (L):" (`maqWaTexto`; v379: sem a frase de explicação e com uma linha em
  branco entre os campos, para não digitar na linha errada). Os dois campos ficam no fim porque o cursor do
  WhatsApp já cai ali; origem fica como tanque e o operador é quem mandou a mensagem. `waInterpreta` lê **Horas:**
  como horímetro e **Volume (L):** como litros (com ou sem colchetes) e continua lendo as mensagens antigas.
  O texto fica gravado no QR: etiquetas já impressas seguem abrindo a mensagem antiga até serem reimpressas
  (Cadastro → 🏷️ Etiquetas WhatsApp).
- **Horímetro anterior na mensagem do WhatsApp (v356)** — logo abaixo da máquina a mensagem traz
  "🕐 Horímetro anterior (horas): 1.250 h — último lançamento até dd/mm/aaaa" (`maqHorimetro`: último abastecimento,
  leitura, OS ou horímetro inicial). Como o QR é impresso, o valor é o do dia da etiqueta e a linha diz a data;
  reimprimir as etiquetas atualiza. `waInterpreta` ignora essa linha ao ler o horímetro (só vale "Horímetro atual").
- **Mensagem do WhatsApp das máquinas mais clara (v355)** — o QR da etiqueta abre agora:
  "⛽ *ABASTECIMENTO* / 🚜 *máquina* (negrito) / Digite depois dos dois-pontos e envie: / ⏱ Horímetro atual (horas): /
  ⛽ Litros abastecidos: / 🛢 Origem (tanque ou posto): tanque / 💲 Valor pago (só se posto): / 👤 Operador: / 📝 Obs: /
  _[m:id]_" (`maqWaTexto`). `waInterpreta` aceita explicação entre o rótulo e os dois-pontos, ignora negrito/itálico e
  emojis, acha a máquina na 2ª linha quando não há etiqueta, e lê **Operador** (vale como quem abasteceu, no lugar
  do nome do remetente) e **Obs** (vai para a observação do registro). As mensagens no formato antigo continuam
  sendo lidas.
- **Correção: dose da bula em mL/ha comparada com L/ha (v354)** — "600 a 1.000 mL/ha" marcava 0,6 L/ha como
  "(abaixo)". `_doseConv` converte a faixa da bula para a unidade do insumo (mL↔L, g↔kg↔t) antes de comparar e mostra
  "0,6 a 1 L/ha" (a faixa original fica no tooltip). Dose que não é por hectare (mL/100 kg de sementes) ou unidade
  incompatível: mostra como está na bula e não compara.
- **Dose da bula por cultura na Operação de Campo (v353)** — embaixo de cada insumo da tabela "registrar execução",
  "📖 bula: 0,15 a 0,25 L/ha · Soja" (`bulaDoseTag`/`bulaDoseCultura`): usa a cultura do talhão (safrinha quando a
  operação é da safrinha) e procura primeiro a dose daquela cultura no CATÁLOGO EXTRA (bula lida pela IA, v351; achado
  pelo registro da ficha, pelo nome ou pela marca), senão a faixa geral da ficha da bula (dose mín/máx). Dose
  planejada ou realizada fora da faixa ganha "(acima)"/"(abaixo)" em âmbar. Só informação: nada bloqueia; sem bula,
  não aparece nada. Insumo extra também.
- **Ler a bula em PDF com a IA (v351)** — na ficha da bula (Preços → Bulas, ou "cadastrar" na recomendação), o botão
  **🤖 Ler a bula com a IA** (`bulaIaLer`): manda à planilha o PDF já anexado no Drive (link da ficha) ou um PDF
  escolhido no aparelho (até 8 MB), payload `__bulaIa`. A planilha lê com a IA e devolve os campos da ficha
  (ingrediente ativo, concentração, pH, dose mín/máx, carência, reentrada, classe tox., grupo/IRAC-FRAC-HRAC,
  formulação, registro, embalagem, obs.), que entram marcados para conferir e Salvar, com uma tabela de dose, carência
  e alvos por cultura. O registro vai para a aba **CATÁLOGO EXTRA** da planilha e o app o mescla ao 🏛️ Catálogo MAPA
  (`agrofitExtraMescla`, chave `catalogo_extra` do puxar): produto que não está nos dados abertos do MAPA (caso real:
  Verdavis) passa a aparecer na busca, no seletor de insumo e na ficha do catálogo, com a marca "🤖 bula lida pela IA",
  alvos e dose por cultura vindos da bula. Registro que já existe no catálogo oficial não é substituído. Code.gs v351.
- **Saldo na Operação de Campo (v350)** — na tabela "Detalhes · registrar execução", cada insumo mostra embaixo do
  nome a etiqueta de estoque (`campoEstoqueTag`): ✅ saldo, ⚠ "saldo X · falta Y" ou ⛔ "sem estoque", comparando o
  saldo atual com dose (realizada, se digitada; senão planejada) × área da operação (`opAreaDe`). Insumo extra
  também. Operação concluída não mostra (a baixa já saiu do estoque). Só informação: nada bloqueia.
- **Estoque na recomendação (v349)** — a tabela de insumos da Recomendação ganhou a coluna **Estoque**
  (`recomEstoqueDe`/`recomEstoqueHtml`): ✅ saldo quando cobre dose × área, ⚠ "falta N" com o saldo quando cobre em
  parte, ⛔ "sem estoque", e "N em outras recomendações" quando recomendações enviadas e não aprovadas já usam o
  produto (`recomComprometido`; se o que sobra não cobre, ⚠ "pode faltar"). Link **similares ▸** (`prodSimilares`):
  produtos da mesma classe com ingrediente ativo em comum (`ativoToks` compara os nomes sem acento e sem termos de
  sal/éster/ligação) e saldo, do mais parecido e maior saldo para o menor; no rascunho, **Trocar** (`recomTrocarIns`)
  põe o similar no lugar mantendo a dose. Rodapé "📦 Estoque: …" só quando há problema (`recomEstoqueResumo`). A
  busca de insumo (🔍) mostra o saldo de cada produto do portfólio. Nada bloqueia o envio, o retorno nem a aprovação.
- **Fluxo automático por produtor (v348)** — (1) **Aprovação automática** (planilha, CONFIG NFE → AUTO APROVAR):
  nota de rotina (fornecedor conhecido pelo de-para, IA confiante, valor dentro do limite, sem armazém nem entrada em
  dobro) vai para EM TRÂNSITO sozinha; a caixa de entrada mostra "🤖 Aprovadas sozinhas" (`nfeAutoHtml`, lista
  `NFE_LISTA.auto`) com **↩ Desfazer** (`nfeReabrirStatus`), e o cartão das que sobraram traz na OBS o motivo
  ("não aprovou sozinha: fornecedor novo…"). (2) **Usuário ligado ao produtor** (Usuários → "Produtor deste
  usuário", `u.produtor`, payload `__usuarios.salvar.produtor`): operador com CPF ligado vê em Notas só as NF-e dele
  ("Suas notas", `nfeSoMeu`/`nfeNotasVisiveis`); o administrador ganha chips por produtor (`nfeProdChipsHtml`,
  `NFE_UI.prod`); "Aprovar todas" respeita o chip. (3) **Sino** (`notifItens`): "N nota(s) sua(s) para classificar"
  (ou o total, para o admin), nota **em trânsito parada** há mais de TRÂNSITO DIAS e "saiu do armazém — leia o
  DANFE ao chegar", todos vindos do `nfe_resumo` (porProdutor, transitoParado, armazemSaiu). Sem e-mail nem
  Telegram: o aviso é o sino do app e a notificação do aparelho que já existia. Code.gs v348.
- **Armazém geral: o caminho da mercadoria não entra em dobro (v347)** — caso real: a NF de venda do fornecedor
  (entrega no armazém) e as duas notas do armazém (depósito 1934 e retorno 5906) do mesmo produto entraram três
  vezes, porque foram aprovadas antes da v317. Agora: (1) `nfeArmazemTexto` reconhece nota de armazém pelo **texto**
  (emitente "ARMAZÉNS GERAIS", natureza "depósito fechado / retorno de depósito" + NF de venda citada), mesmo com
  CFOP genérico x949 — `nfeTipoDaNota` devolve DEPOSITO/RETORNO_DEP; (2) `nfeConfirmar` **trava** a entrada de
  depósito/retorno/estorno (antes era só "continuar?") citando a NF de venda; (3) venda com entrega no armazém:
  "Já chegou — dar entrada" pergunta antes (o normal é pôr em trânsito); (4) **entrada em dobro** —
  `nfeEntradaDobrada` acha o mesmo produto e quantidade (±1%) já entrados por outro fornecedor até 60 dias
  (`COMPRAS.registros`): aviso vermelho na conferência (`nfeDobradaHtml`), pergunta ao confirmar, e `nfeAprovar`
  para com a tela aberta; (5) abrir o XML de uma nota de armazém que já deu entrada explica e manda "Desfazer
  recebimento"; (6) alerta ⚠ "recebida como compra, mas é nota de armazém" (varredura do Code.gs) vem com o botão
  **↩ Desfazer recebimento**. Code.gs v347 (ver `sync/README.md`).
- **DANFE em PDF na pasta (v346)** — a planilha lê PDF da `NFe/Entrada` e da pasta extra com a IA e monta um XML
  mínimo (ORIGEM "pdf", `infCpl` "DANFE em PDF lido por IA — confira os valores"). No app: cartão com a marca "📄
  lida do DANFE em PDF" e **sem Aprovar em um toque** (`nfeOrigemPdf`); "Aprovar todas" e a contagem de prontas a
  ignoram; `nfeAprovar` abre a conferência e para; a conferência mostra o aviso (`nfeNotaDePdf`, via `infCpl`), com as
  observações do PDF. Quando o XML oficial chega, a planilha substitui os dados (ver `sync/README.md`). Code.gs v346.
- **Nota de despesa — cantina, escritório, limpeza, veículos (v345)** — na conferência, "💳 Esta nota é despesa
  (não entra no estoque)" (`nfeDespesaOn/Off`, `imp.despesa={categoria}`; categorias `NFE_DESP_CATS`). Com a nota
  marcada, os itens recolhem num resumo e o botão vira "💳 Registrar despesa (R$ …)" (`nfeConfirmar('despesa')`):
  a planilha recebe RECEBIDA com todos os itens IGNORAR, sem entrada no razão, `categoria` escolhida e obs "despesa:
  …" — o título a pagar nasce nessa categoria (vencimento na emissão, forma de pagamento do XML). Sugestão automática
  (`nfeDespesaSugerida`): fornecedor de alimentação (supermercado, padaria, açougue…), de escritório/limpeza
  (papelaria, farmácia…) ou cupom fiscal (CFOP 5929/6929). Memória por fornecedor no de-para (`cnpj|*despesa`,
  destino `despesa`, MÁQUINA = categoria): a próxima nota abre marcada e o cartão da caixa de entrada mostra "💳
  Despesa · categoria" com **Aprovar** em um toque. `FIN_CATS` ganha Alimentação, Escritório / limpeza e Veículos.
  Code.gs v345 (de-para aceita destino `despesa`; categorias na sugestão da IA do extrato).
- **Pasta extra de XML (v344)** — a planilha passa a ler também outra pasta do Drive (linha `PASTA EXTRA` na CONFIG
  NFE; ex.: a pasta do ano onde a automação do e-mail salva os anexos em `2026/11/Geral/Notas Fiscais`). Só leitura:
  nada é movido; só subpastas e arquivos dos últimos `PASTA EXTRA DIAS` (60). O diagnóstico da pasta mostra
  "📁 Pasta extra: N pasta(s) · N XML · N nova(s)" (`c.extra`). Code.gs v344.
- **Revisão da tela Notas, fase 2 — limpeza e celular (v343)** — (1) saiu de vez o resto da compra digitada à mão
  (`compraDraft`, `compraNovoDraft`, handlers `cmpMapa/cmpAddItem/cmpDelItem/cmpSave`, inputs `data-cmpf/cmpi`) e o
  `nfeDriveOpen` sem uso; (2) os avisos da pasta (rejeitados, erros, busca parada, leitura parcial) ficam recolhidos
  em "🛠 Diagnóstico da pasta" (`nfeDiagHtml`), que abre sozinho só com erro ou leitura em andamento; (3) instruções
  técnicas ("rode setupNfe", "ANTHROPIC_KEY", "autorizarPermissoes") só para admin (`nfeEhAdmin`); operador vê "avise
  o escritório"; (4) na conferência de nota de insumo cada item mostra só "📦 Insumo" + "outro destino ▸"
  (`nfeDestMais` abre Máquina/Oficina/Benfeitoria/Tanque naquele item); nota de peças mostra os 5 direto;
  (5) link "📂 Pasta NFe/Entrada" (`nfePastaLink`) no rodapé e no texto de lista vazia — a planilha devolve o id em
  `nfe_lista` (`pasta`, Code.gs v343).
- **Revisão da tela Notas, fase 1 — correções (v342)** — (1) o botão "♻️ Reclassificar" do alerta amarelo chamava
  uma ação inexistente (`nfeReclassificar`) e não respondia; (2) "↩ Estornar entrada" só para admin e avisa quando a
  compra não está no aparelho (`excluirCompra` devolve `false`) em vez de dizer "estornada"; (3) "Aprovar" e "Aprovar
  todas" com trava de toque duplo (`_nfeAprovBusy`); faturamento com produto em EM PEDIDO manual não é aprovado em um
  toque (a pergunta de abater fica para a tela); (4) "Reabrir e conferir" só abre a conferência se a planilha reabriu;
  (5) compra vinda de NF-e com a planilha ligada perde o 🗑 (o certo é "Desfazer recebimento"); (6) os campos "tudo →
  máquina / benfeitoria" guardam o que foi digitado (`imp.maqAll/benfAll`) e sobrevivem ao redesenho; (7) botões de
  confirmar não ficam mais `disabled` com item pendente: ficam esmaecidos (`data-falta`) e o toque explica o que falta
  (o 1º toque depois de digitar a máquina era engolido); (8) palete, embalagem, brinde, bonificação e item de R$ 0,00
  caem em Ignorar (`_RX_ITEM_IGN`) — "pallet de madeira" caía em Benfeitoria; (9) CPF do produtor formatado na
  conferência; (10) lista com erro de conexão não mostra o texto de "nenhuma nota"; "Desfazer recebimento" avisa quando
  a NF-e não está ligada; respiro entre título e subtítulo dos painéis.
- **Importar inventário do AgroGestão (v341)** — Cadastro de máquinas → "📥 Importar inventário (PDF)". Lê o
  relatório "Inventário de Máquinas" no próprio aparelho (`invLerPdf`: pdf.js 3.11.174 do cdnjs, carregado só na
  hora; texto por célula + faixas vermelhas = bens baixados) e monta a conferência (`invParsePaginas` acha as colunas
  pelo cabeçalho ID · Máquina · Chassi · Ano · Tipo · Valor Novo · Data Aval. · Avaliação · Depreciação · Valor Atual;
  junta nome quebrado em duas linhas). Casamento com o que já existe (`invCasar`): mesmo `#id` já importado, nome
  igual ou parecido (≥ 2 palavras em comum e números do modelo iguais). Tabela com ☑, grupo (`INV_GRUPOS` →
  `MAQ_GRUPOS_LISTA`) e "No app". `invGravar` → `maqCadSalvar`: nome, grupo, ano, identificação ("AgroGestão #id ·
  chassi"), `valorCompra` = valor novo e `m.inv` {agId, chassi, tipo, valorNovo, dataAval, avaliacao, deprec,
  valorAtual, baixada}; baixados entram inativos. Aparece no card do Cadastro, na ficha ("Inventário") e no KPI
  "Valor da frota (inventário)" do Painel. Sem Code.gs novo.
- **Checklist pré-uso do operador (v340)** — tela `#/checklist` (módulo Máquinas; máquina pelo seletor ou pelo QR
  da etiqueta). Itens por grupo (`CHECK_PADRAO`: Geral + os do grupo da máquina, ou a lista própria gravada no
  Cadastro em `m.checkItens`, um por linha), cada um com OK / Problema (com observação) / — (não se aplica), horímetro,
  observação geral e fotos (mesma fila `fotoPend`, agora com `ckId`, e o mesmo `__campoFoto`). **Concluir** grava
  `OV.checkMaq[id]` (`resultado` aprovado/reprovado); item com problema abre **OS corretiva aberta** na hora
  (`osGravar`, `desc` "Checklist pré-uso: …", `ckId`); o horímetro informado vira leitura (`ab-ck-<id>`).
  Reprovado com a OS ainda aberta aparece como ⛔ na própria tela, no card do Painel (`maqAlertas`), na ficha
  ("Último checklist" + histórico) e no sino (atraso). Sync: `LOTE_TIPOS.__checklist` → aba `CHECKLIST APP`
  (`checklist_app`), merge por `_u`, excluídos com `del`. Precisa do Code.gs v340.
- **Preventivas por data e documentos (v339)** — item do plano aceita "a cada X horas", "a cada X dias" ou os dois
  (`cadaH`, `cadaDias`, `ultData`/`criado`; vence o que chegar primeiro). `planoStatus` devolve `falta` (h), `faltaD`
  (dias), `proxD` e `st`; `planoTxt` monta "faltam 130 h · faltam 12 dia(s)" / "vencida há…"; `planoCada` mostra
  "250 h ou 6 mês(es)". **Documentos** no Cadastro (`m.docs`: licenciamento, seguro, IPVA, NR-12, laudo, garantia,
  outro; vencimento, obs, link): `maqDocsStatus` (vencido / ≤ 30 dias / ok), listados na ficha e no PDF; alertas no
  card do Painel (`maqAlertas`) e no sino (`notifItens`: atraso e semana, quem pode ver a frota). Tudo no JSON da aba
  MÁQUINAS APP (sem Code.gs novo).
- **Custo-hora completo (v338)** — o Cadastro ganhou o bloco **Custo fixo**: valor de compra, valor residual, vida
  útil (h), seguro + licenciamento (R$/ano), operador (R$/mês) e uso esperado (h/mês, padrão 160). `maqCustoFixoH(m)`
  = depreciação (compra − residual) ÷ vida útil + seguro ÷ (h/mês × 12) + operador ÷ h/mês. `maqCustos` passa a
  devolver `custoHVar`, `fixoH`, `fixo` (parcelas), `fixos` (fixo × horas), `totalVar` e `custoH` = variável + fixo —
  com isso o Painel, a ficha, os PDFs e o custo real das operações no Campo (`opMaqReal`) já usam o valor completo.
  Campos guardados no JSON da aba MÁQUINAS APP (sem Code.gs novo).
- **Ficha da máquina (v337)** — tocar no nome da máquina no Painel da frota ou no Cadastro abre `maqFichaOpen(id)`:
  resumo (grupo, horímetro, horas na safra, combustível, consumo × planejado, peças e serviços, custo-hora real ×
  planejado, próxima preventiva, alertas), botões Abastecer / Nova OS / PDF / Cadastro, **gráficos por mês** em SVG
  puro (`maqGraficoSvg`: combustível e peças em R$, litros, L/h médio, horas no Campo), horas por talhão, plano de
  preventivas e **histórico unificado** (`maqHistorico`: abastecimentos, leituras de horímetro, OS, peças das notas e
  horas do Campo, em ordem de data). `maqPorMes` agrega os últimos 12 meses.
- **"Enviar agora" manda o conjunto inteiro (v335)** — o envio automático manda só o que mudou desde o último envio OK
  (`loteDelta`); se um envio antigo falhou no meio, um registro podia ficar para trás (contagem de stand que não
  chegou ao outro aparelho). O botão manual **Enviar agora** (`syncPush` não-auto → `loteEnviarTudo(true)`) agora
  envia todos os registros de todos os tipos, ignorando o "já enviado"; a planilha mescla por chave/`_u`.
- **Preços: mescla por registro entre aparelhos (v334)** — antes o envio regravava a aba `PREÇOS APP` inteira e o
  puxar substituía a lista local: dois celulares cadastrando, o último apagava o do outro (foi assim que o VERSATILIS
  sumiu). Agora cada item/referência leva `_u` (carimbo posto em `savePrecos` comparando com a última foto,
  `_precosSnap`) e as exclusões viram lápides em `safra.excl`; `precosApplyPulled` mescla por chave (produto /
  classe|produto): o mais novo vence, registro só local continua, lápide mais nova apaga. Precisa do Code.gs v334.
- **Fotos do Drive baixadas pela planilha para compartilhar (v333)** — no iPhone o `fetch` direto do
  `drive.google.com/thumbnail` falha (CORS) e o compartilhar caía no texto com links. Agora cada foto é pedida à
  planilha (`driveGet({acao:'drive_arquivo', tipo:'fotos', id})` → base64 → `_b64File`); se o Code.gs for antigo,
  tenta o download direto como antes. Precisa do Code.gs v333.
- **Capa e cabeçalho nas fotos compartilhadas (v332)** — ao compartilhar, cada foto recebe uma faixa no alto com tipo ·
  talhão · data e quem/resumo (`ocFotoCarimbar`, canvas no tamanho original), e uma **capa** 1080×1080 com o texto
  completo (`ocCapaFile`) vai como 1º arquivo — no WhatsApp o cabeçalho aparece antes das fotos, e uma foto encaminhada
  sozinha continua identificada. Botão mostra "Enviar (capa + N fotos)".
- **Compartilhar a ocorrência leva as fotos (v331)** — o botão Compartilhar da folha do registro era só um link do
  WhatsApp com o texto. Agora `ocCompartilharPrep(id)` baixa as fotos do Drive (miniatura `sz=w1600`) e junta as
  pendentes do aparelho; o botão vira **📤 Enviar (N fotos)** e o 2º toque chama `navigator.share` com os arquivos
  (o navegador só aceita compartilhar arquivo dentro do toque, sem download no meio). Sem suporte a arquivos ou se o
  download falhar: compartilha o texto, que agora traz os links das fotos e da posição 📍 (`ocShareTexto`).
- **Sem "Nova compra digitada à mão" na tela Notas (v330)** — o painel de compra manual saiu da `#/entradas`; a entrada
  no estoque é só pela NF-e (Importar XML / Drive / Receber nota). A lista "Compras registradas" continua. O botão da
  tela Estoque virou "📥 Notas". As funções do rascunho (`compraDraft`, `cmpSave`…) ficaram no código, sem tela.
- **Item apropriado liberava a nota só depois de mexer em outro campo (v329)** — na conferência da NF-e, digitar a
  máquina/benfeitoria (`data-nfi="maq"`) ou trocar o tipo do gasto saía do handler com `return` antes do
  `recRerender()`, então "Já chegou" e "Pôr em trânsito" ficavam travados com "Falta resolver 1 item". Agora redesenha.
- **Coordenadas, Monitoramento sincronizado e mapa de calor (v328)**
  - Ocorrências/anotações: o formulário pega a posição do celular sozinho ao abrir (`ocCaptureGPS`, 1 tentativa) e tem o
    botão **📍 Pegar posição**; o registro guarda `lat/lng/acc` (vai para a planilha com o resto), o cartão e a folha
    mostram o link 📍. No Mapa, cada anotação com posição vira um ponto com o ícone do tipo; tocar abre o registro.
  - Monitoramento agora **sincroniza** (aba `MONITORAMENTO APP`, payload `__monit`, mesmo padrão das ocorrências:
    `monitMapa/monitSig/monitApplyPulled`, `monitLista()` ignora `del`). Registro leva `quem` e `_u`; excluir marca `del`.
  - **🔥 Calor** (menu Ferramentas do Mapa): grade de células (20/30/40 m conforme o tamanho do talhão) só dentro do
    contorno; cada célula soma os registros de Monitoramento com GPS ao redor (peso gaussiano, raio ~50 m) pesados por
    nível ÷ limiar. Amarelo = baixa, laranja = perto do limiar, vermelho = acima. Filtros de categoria, alvo e período
    (30/60/90 dias, safra); escolha guardada no aparelho. Tocar na célula: registros, alvos, nível médio × limiar,
    últimas datas e link para o Monitoramento. Pontos 🐛 ganharam link "Abrir o monitoramento".
  - Ficha do talhão lista os monitoramentos (alerta "acima do limiar", 📍). Menu do Campo ganhou o atalho **Ocorrências**.
- **Stand na ficha do talhão = média das contagens (v327)** — `standResumoTalhao(tid)` faz a média de população,
  pl/m, % da meta e CV de todas as contagens da safra (data ≥ plantio real); a linha "Stand" mostra "média de N
  contagens · última dd/mm". Se só houver contagem com data anterior ao plantio, a linha avisa em vez de sumir. As
  contagens também entram na lista "Ocorrências e aferições" da ficha (link para `#/stand`).
- **Abrir a ocorrência pela ficha do talhão e pela Timeline (v326)** — tocar na anotação/ocorrência na ficha do
  talhão (Mapa), no cartão da Timeline ou na linha do Painel de Campo abre a folha `ocDetalheOpen(id)` com o
  texto, os campos, quem registrou, as fotos grandes (miniatura do Drive `sz=w800`, toque abre o arquivo), as fotos
  ainda pendentes (⏳/⚠ com Reenviar/Compartilhar) e atalhos para a tela de Ocorrências do talhão e WhatsApp.
  `camposEventos` leva `ocId`; o cartão ganha `data-act="ocAbrir"`.
- **Cabeçalho fixo na tabela de Estoque (v325)** — ao rolar os insumos, os nomes das colunas (Inicial, Custo inicial,
  Em pedido…) ficam visíveis logo abaixo da barra do topo. Como a tabela está numa caixa com rolagem lateral
  (`.table-wrap`) e a rolagem vertical é da página/`.main`, o `position:sticky` do `<thead>` não funciona; `fixHdTick`
  clona o cabeçalho numa camada fixa (`.fix-hd-box`) com as mesmas larguras de coluna, mostra quando o original some
  para cima e acompanha a rolagem lateral (`translateX`). Vale para qualquer `<div class="table-wrap fix-hd">`.
- **Foto do campo nunca é descartada (v324)** — a foto só existe no aparelho que tirou; depois de 3 respostas da
  planilha sem o link ela fica **parada** (`p.parada` = motivo, ⚠ na miniatura) e o envio automático pula as paradas.
  No cartão da ocorrência com foto pendente: **↻ Reenviar fotos** (`ocFotoRetry`, limpa a marca e chama
  `ocorFotosEnviar({forcar:true})`) e **📤 Compartilhar fotos** (`ocFotoShare`: `navigator.share` com os arquivos,
  senão baixa no aparelho). Só foto vazia (`data:,`) continua sendo descartada.
- **Fotos do campo sem loop e sincronização no campo (v323)** — uma foto que a planilha aceitava mas devolvia sem link
  (`ok 0`) ficava na fila para sempre e era reenviada a cada sincronização, segurando todo o resto no celular com
  sinal fraco. `fotoSubir` (usada por ocorrências e misturas) descarta foto vazia na hora e, se a planilha responder
  3 vezes sem o link, descarta com aviso no log/toast; sem sinal a foto continua na fila. Saindo do app (`keepalive`)
  a foto não é enviada (o navegador recusa corpo grande nesse modo). `recFotoReduzir` rejeita canvas vazio
  (`data:,`). `getServerHash` ("Checar mudanças") tenta 2 vezes: no iPhone o 1º pedido depois de voltar do segundo
  plano falha na hora e o app baixava a planilha inteira à toa.
- **Edição presa de produto fora do portfólio (v322)** — estoque/pedido/custo inicial de um produto que não está mais
  no portfólio do app (sumiu de Preços ou foi renomeado) fazia a planilha responder `produto não encontrado` a cada
  envio. `edicoesOrfas` agora segura essas edições (`edicaoProdutoOrfa`), como já fazia com talhões sem aba; a tela
  Sincronizar mostra o aviso com o nome do produto, o atalho para cadastrar de novo com o mesmo nome (a edição volta a
  ser enviada sozinha) e o botão Descartar.
- **Insumo novo ganha linha no PORTIFÓLIO sozinho (v321)** — produto cadastrado só em Preços (aba Cadastrar insumos ou
  "Novo produto" da nota) não existia na aba `PORTIFÓLIO`; ao usá-lo no planejamento (estoque, pedido, operação), a
  planilha respondia `produto não encontrado` a cada envio. Agora `buildFieldEdits` põe um edit `addprod` (empresa,
  classe, nome, preço) na frente das edições para cada produto desses (`addprodPendentes`), e o `Code.gs` cria a linha
  (mesmo caminho do "Alimentar planejamento"). Autoconserto em `syncPush`: se mesmo assim vier `produto não encontrado: X`
  e X existe no app, marca X e reenvia uma vez com o `addprod`.
- **Cadastrar insumos (v320)** — aba nova no módulo Preços (`#/insumos`, "➕ Insumos"): formulário com nome, classe
  (lista das existentes), unidade no app, fabricante, preço à vista/a prazo ou % sobre a referência da classe, e o botão
  **🏛️ Catálogo MAPA** (defensivo ou cultivar) que preenche nome, classe, fabricante, unidade e cria a ficha da bula.
  Avisa nome já existente (não duplica; atalho para abrir em Preços) e % com classe sem referência (mostra o preço
  calculado quando há). Ao cadastrar, o insumo entra no portfólio da safra ativa e no `PROD` (`agProdutoGarantir`),
  com a data (`criado`); a lista "Cadastrados recentemente" mostra os últimos 20 com atalhos para Preços e bula. O
  painel Portfólio da tela Preços ganhou o atalho "➕ Cadastrar insumo (formulário)". Sincroniza pelo caminho normal
  dos preços (automático ou "Enviar para a planilha").
- **Desfazer recebimento (v319)** — nota recebida por engano como compra (caso real: as notas de depósito e de retorno
  do armazém da Bravo, recebidas como compra do Cruiser) ganha o botão **↩ Desfazer recebimento** na lista de compras
  (admin, NF-e ligada; nas duas vistas). Na planilha, `__nfeReabrir{forcar, recebida}` desfaz tudo de uma vez: entrada no
  razão, compra no COMPRAS APP, itens, títulos em aberto (cancelados com o motivo), apropriações e diesel no tanque;
  limpa RECEBIDA EM/POR e **relê o XML**: depósito, retorno de depósito ou estorno já ficam IGNORADAS com o motivo e
  ligadas à nota de venda; o resto volta para "a classificar". O app tira a compra do aparelho (sem reenviar a
  exclusão) e mostra no toast o que a nota virou (`nfeDesfazerRecebimento`).
- **Fluxo do armazém geral (v318)** — a compra entregue via armazém segue as notas: (1) a **nota de venda** do
  fornecedor com entrega num terceiro (`entrega` ≠ destinatário) mostra o aviso "Entrega no armazém X: confirme e ponha
  em trânsito" (`nfeEntregaTerceiro`/`nfeEntregaHtml`); (2) a nota de **depósito** do armazém fica IGNORADA e anota na
  nota de venda "🏬 no armazém desde…"; (3) a nota de **retorno de depósito** (entrega) fica IGNORADA, ligada à nota de
  venda (CHAVE REFERENCIADA) e anota nela "🚛 saiu do armazém — receber na fazenda"; (4) em **Receber nota**, o DANFE do
  armazém abre a conferência da **NF de venda** ligada (a planilha devolve `viaArmazem`), com um banner explicando, e o
  recebimento é registrado na nota de venda (`payload.viaArmazem` marca a nota do armazém como entregue). A lista
  "Em trânsito" mostra essas observações.
- **Armazém geral, estorno e custo com desoneração (v317)** — casos reais: (a) compra da Syngenta entregue via
  armazém (Bravo): a nota de **venda** 5102 é a compra; a **entrada simbólica para depósito** (1934) e o **retorno de
  depósito** (5906) viraram compras também e o estoque ficou em 360 L em vez de 120; (b) **estorno** (NF-e de ajuste,
  finNFe 3) da ADM anulando uma contranota de soja. Agora: tipos **DEPOSITO** (CFOP 905, 923, 934), **RETORNO_DEP**
  (906, 907) e **ESTORNO** (finNFe 3 ou natureza "estorno") ficam fora do estoque: itens já marcados Ignorar, botão
  "Ignorar esta nota" em destaque, aviso cita a nota referenciada e a NF de venda citada nas observações do armazém
  (`nfeRefHtml`, `nfeNfVendaCitada`); nunca viram "venda do produtor" (soja depositada em armazém também não). A
  captura já grava essas notas como IGNORADA com o motivo (qual nota receber) e, no estorno, põe o alerta ⚠ na nota
  anulada; "Receber nota" na fazenda com o DANFE do armazém responde qual nota receber. CFOP 501/502 (fim específico
  de exportação) contam como compra/venda e 503/504 como devolução. Grão (soja, milho…) nunca recebe a sugestão
  "Máquina?". **Custo real**: ICMS desonerado abatido do total da nota (`indDeduzDeson = 1`) é descontado do custo
  do item e do valor apropriado (R$ 633,14/L → R$ 512,84/L no caso real); aparece como "ICMS desonerado −R$…".
- **Devolução ao fornecedor pela NF-e (v316)** — cada nota da troca faz a sua parte no estoque: a nota de saída
  "Remessa de troca" (TROCA) dá **entrada** no lote novo pelo preço da nota, sem título; a NF-e de entrada
  "troca/entrada" do fornecedor (RETORNO) ganha o botão **↩ Confirmar devolução (saída do estoque)**: cada item
  mapeado vira uma linha **SAÍDA** no razão MOVIMENTAÇÃO ESTOQUE com a etiqueta da nota, pelo custo médio do dia, e a
  nota fica **DEVOLVIDA** na planilha (`nfeConfirmarDevolucao`, payload `__nfeClassifica{status:'DEVOLVIDA', saida}`).
  Se a devolução for maior que o saldo, o app avisa. Uma nota de devolução recebida **por engano** como compra abre
  mesmo assim: a planilha apaga a entrada errada e a compra no mesmo pedido (mesma etiqueta) e a compra sai da lista
  do aparelho. O extrato do produto lista as devoluções nas saídas (`DATA.movimentacao.devol`) e o custo médio conta
  com elas. "Ignorar esta nota" continua para o caso de o produto nunca ter entrado. (Desfaz a "troca neutra" da v315.)
- **Troca neutra (v315)** — a nota "Reposição do fornecedor (troca)" passa a vir com os itens já marcados **Ignorar** e o
  botão "Ignorar esta nota": o lote velho já está no estoque e o novo só toma o lugar dele (o app não lança saída
  avulsa). Se o produto velho nunca entrou, é só desmarcar "Ignorar" e dar entrada.
- **Troca e devolução com o fornecedor (v314)** — caso real das notas da AGROPLACE: o fornecedor trocou um lote de
  foliar e emitiu (a) uma nota de **saída** CFOP 6949 "Remessa de troca" com o lote novo e (b) uma **NF-e de entrada**
  (`tpNF = 0`) CFOP 2949 "Remessa de troca/entrada" para receber o lote velho de volta. A (b) era marcada "Venda do
  produtor" (nota de entrada + produtor destinatário). Agora: (1) a contranota do comprador precisa ter **CFOP de
  compra** (x101–x125, x401–x405, entrega futura — `nfeCfopCompra`); NF-e de entrada de terceiro sem esse CFOP vira o
  tipo novo **RETORNO** ("Mercadoria voltando ao fornecedor"): não é venda, nada entra no estoque, itens já marcados
  Ignorar, botão **Ignorar esta nota** na conferência (`nfeTipoDaNota`); (2) nota de saída com CFOP x949 e natureza
  "troca/reposição/substituição/garantia" vira o tipo **TROCA** ("Reposição do fornecedor"): entra no estoque com o preço
  da nota, sem título a pagar; (3) o app lê a natureza da operação (`natOp`) do XML e o nome do CFOP 1949/2949 passa a
  ser "outra **entrada**"; (4) na planilha, nota RETORNO/TROCA ou com "sem pagamento" (tPag 90) e sem parcela não gera
  título no Financeiro, e a captura reavalia as notas A CLASSIFICAR marcadas VENDA PRODUTOR ou OUTRA.
- **Revisão do Administrativo, fase 5 — refinamentos (v313)** — (1) o sino 🔔 passa a listar títulos vencidos (em
  atraso) e os que vencem em 7 dias, com atalho para o Financeiro; (2) com mais de um produtor e sem filtro, a aba
  Títulos mostra um resumo **por produtor** (em aberto, vencidos, 7 dias, a receber); tocar filtra; (3) **baixa em
  lote**: checkbox nas linhas em aberto → "Baixar N selecionado(s)" → data e conta únicas → um pedido só
  (`__baixa` com várias baixas, cada uma com o saldo cheio); (4) rascunhos de título e de baixa ficam guardados no
  aparelho por 2 dias (`planejamento_fin_rascunho`) e voltam ao reabrir a tela; (5) o checklist do fechamento usa a
  data final do extrato importado (`EXTRATO ATE <conta>` na CONFIG APP, gravado na conciliação a partir do DTEND)
  em vez do último lançamento; (6) a captura grava os itens do XML na coluna ITENS da NFE RECEBIDAS: o cartão da caixa
  de entrada mostra os 3 primeiros e a busca os encontra antes da IA.
- **"Venda do produtor" só com NF-e de entrada de verdade (v312)** — uma nota de fornecedor emitida com CFOP 1xxx
  (erro comum de ERP, como o 1662 da v307) e destinatário produtor era marcada "Venda do produtor" na captura e no app.
  Agora a contranota do comprador precisa ser NF-e de **entrada** (`tpNF = 0`); CFOP 1xxx numa nota de saída é compra.
  Itens com nome de grão mas que são insumo (SEMENTE DE MILHO, FARELO DE SOJA, ÓLEO…) não contam como produção
  (`_RX_NAO_GRAO`). A captura reavalia as notas ainda "a classificar" marcadas pela regra antiga e as devolve para compra
  com fornecedor/CNPJ do XML (`nfeReavaliarVendas_`). Para uma nota já marcada, "Conferir venda → Não é venda" também
  conserta na planilha (v309).
- **Revisão do Administrativo, fase 4 — segurança (v311)** — (1) com usuários cadastrados na planilha, o
  **Financeiro e os cadastros só chegam a quem entrou com login** (o Code.gs tira `financeiro`/`vendas` do pacote e
  recusa gravações do Financeiro sem sessão, mesmo com EXIGIR LOGIN = NÃO); as telas explicam e oferecem "Entrar";
  (2) a tela Usuários avisa quando EXIGIR LOGIN está em NÃO e já há usuários; (3) o token de sessão vai **no corpo** do
  POST (`cap.sCorpo`), não mais na URL; GET e planilha antiga continuam pela URL; (4) **Sair** apaga do aparelho
  compras, recomendações, fila de NF-e, fotos, extrato e log (ficam só URL da planilha, auto-sync, token da NF-e e
  módulo); (5) `__retorno` só aceita recomendação que existe em RECOM LINKS e limita os campos; (6) ids das planilhas
  SST e Banco de Preços passam a ser lidos da CONFIG APP (`PLANILHA SST`, `BANCO PRECOS`) antes do valor no código.
- **Revisão do Administrativo, fase 3 — conciliação e fechamento (v310)** — (1) lançamento do extrato cujo fornecedor
  tem título em aberto fora da janela de ±10 dias vira "escolha o título" (não mais avulso pronto que duplicava a
  despesa); (2) o mesmo título em duas linhas bloqueia a confirmação; valor pago ≠ saldo aparece na pergunta;
  (3) avulsos ganham campo **CPF/CNPJ** (vai para o Livro Caixa) e a regra DE-PARA BANCO guarda o DOC; (4) linhas sem
  decisão sobem como PENDENTE (outro aparelho vê); (5) o extrato lido e as decisões ficam guardados no aparelho
  (`planejamento_banco`) e voltam ao reabrir a aba; fechar pergunta antes de descartar; (6) **↩ Desfazer** a última
  conciliação (até 7 dias): apaga as baixas e os avulsos e devolve as linhas a pendentes; (7) título cancelado tem
  Reabrir; editar o valor de um título com baixas recalcula PARCIAL/PAGO (app e planilha); (8) reclassificar uma nota
  mantém vencimento, categoria, imóvel, obs e forma de pagamento ajustados à mão nos títulos em aberto; (9) fechamento
  com e-mail que falha registra a pasta como "só salvo" em vez de perder o link.
- **Revisão do Administrativo, fase 2 — integridade (v309)** — (1) remessa de entrega futura: "Aprovar" espera
  carregar os contratos (`nfeRemessaResolver`) e, sem contrato ligado, deixa a nota para a pessoa; a planilha nunca
  mais apaga a CHAVE REFERENCIADA do XML com uma referência vazia; (2) reclassificar uma nota recebida respeita a
  quantidade recebida (falta/avaria) e o fator novo (`nfeQtdItem`), e a planilha mantém quem/quando recebeu
  (`reclass:true`); (3) a entrada no razão vai **no mesmo pedido** da classificação (`cl.entrada`) e do recebimento
  (`payload.entrada`): não fica mais "status gravado, estoque não"; (4) nota "recebida sem XML" que casa depois ganha os
  títulos a pagar e um alerta ⚠ na caixa de entrada com botão Reclassificar; alerta de nota cancelada ganha "Estornar
  entrada"; (5) a planilha recusa rebaixar RECEBIDA para EM TRÂNSITO e receber de novo uma nota já recebida (envio
  atrasado de outro aparelho); ignorar uma nota tira a entrada do razão; (6) "Não é venda" desfaz na planilha e
  fornecedor/CNPJ/produtor voltam do XML; (7) nota EM TRÂNSITO ou contrato registrado por engano pode ser **reaberto**
  (`nfeReabrirStatus`: botão ↩ no contrato sem entrega e link na conferência do Receber) — itens, títulos, apropriações
  e entrada são desfeitos; (8) diesel/Arla só entram no tanque quando a nota **chega** (recebimento) ou na entrada
  direta; ignorar ou cancelar a nota tira do tanque.
- **Revisão do Administrativo, fase 1 (v308)** — correções pequenas achadas na revisão do módulo:
  (1) módulo Máquinas liberável para operadores (`MODULOS_APP` no Code.gs estava sem `maquinas`); (2) toque duplo em
  "Registrar baixa" não grava duas vezes (id nasce ao abrir o formulário + trava `_bxBusy` + botão desabilitado);
  (3) "Notas do mês" do fechamento contava zero (filtro por `docTipo` "NF-e"; agora chave de 44 dígitos ou
  "1 - Nota fiscal"); (4) excluir uma baixa feita pela conciliação solta a linha do EXTRATO BANCO (volta a PENDENTE);
  (5) gravar o WhatsApp das etiquetas limpa o cache da CONFIG APP (o número antigo voltava por 6 h); (6) Receber nota
  com trava contra toque duplo (`REC.enviando`) e "Quem conferiu" já vem com o usuário logado; (7) de-para: cópia local
  já enviada é descartada quando a planilha tem a chave — a planilha vence; (8) a IA não recebe mais o CPF do
  produtor; fator que a IA não informou vem 0 e o app aplica a regra de embalagem, e fator que diverge >25 % da regra
  fica amarelo; (9) "Aprovar todas" espera a venda gravar e não marca como pronta remessa (contrato) nem tipo que não
  entra com item para o estoque (`trava` no cartão); (10) fila de NF-e: recusa definitiva da planilha sai da fila com
  o motivo no toast (`nfeErroPermanente`), só rede/"ocupada" reenvia; (11) remessa de contrato não abate o "em pedido"
  de novo; (12) Cadastros só para ADMIN quando há login, link "registrar compra" só com acesso, teclado numérico em
  Inicial/Em pedido; login com mensagem única (não revela logins).
- **Tabela de CFOP na conferência (v307)** — o tipo da nota passa a ser decidido pelos 3 últimos dígitos do CFOP
  (`CFOP_TAB`, igual no Code.gs): além de venda, faturamento e remessa, agora há compra de combustível/lubrificante,
  bem do ativo, uso e consumo, bonificação, demonstração, conserto/serviço, industrialização, devolução, energia,
  comunicação/frete e consignação/vasilhame. Cada tipo tem um aviso explicando o que acontece e o destino sugerido
  dos itens (diesel/Arla → Tanque, óleo → Máquina, bem → Máquina, consumo → Oficina, energia/frete/vasilhame →
  Ignorar). O CFOP aparece com o nome (`CFOP_NOME`) no item e no cartão. Confirmar um tipo que "não entra" com item
  no estoque pede confirmação. Caso que motivou: óleo 15W40 com CFOP 1662 aparecia como "Outra operação".
  Ver `docs/NFE_RECEBIMENTO.md` §6.
- **Busca na caixa de entrada de Notas + arquivos de outra conta (v306)** — campo 🔎 acima dos cartões: filtra por
  fornecedor, nº da nota, CNPJ, produtor, tipo, data, valor, chave e o que a IA reconheceu (produto/máquina); várias
  palavras = todas precisam bater; mostra "n de N"; a busca sobrevive ao redesenho (`NFE_UI.q`, `nfeAplicaBusca`).
  Na planilha, arquivo lido que não pode ir para a lixeira ("Access denied: DriveApp" = arquivo de outra conta do
  Google) é movido para `NFe/Lidos` ou só desligado da Entrada; se nada funcionar, a nota fica registrada, o arquivo
  entra numa lista de "já lidos" (`NFE_ARQ_FEITOS`) e não é lido de novo — acaba o erro repetido a cada 15 min. A
  mensagem diz o passo que falhou (ler / gravar / tirar da Entrada) e o app explica o que é "Access denied".
- **Máquinas do cadastro na lista "Máquina ou bem" (v305)** — na conferência da NF-e (peças, oficina) e no
  Financeiro, a lista de máquinas (`maqListaManut`) agora inclui as cadastradas no módulo Máquinas (aba MÁQUINAS APP),
  não só as da CUSTO OPERAÇÃO e as que já apareceram em notas. Ex.: caminhão MB1313 cadastrado passa a aparecer ao
  digitar parte do nome.
- **Caixa de entrada de Notas: avisos legíveis (v304)** — os arquivos rejeitados aparecem **agrupados por motivo**
  ("7× NFS-e (nota de serviço) — não entra no estoque…"), com os nomes escondidos num "n arquivos" e a contagem
  total; a planilha agora diz o que o arquivo é (NFS-e, CT-e, NFCom, MDF-e, carta de correção, manifesto…) em vez de
  "não é XML de NF-e". Erro de permissão do Drive vira **um** aviso só, com quantos arquivos esperam na NFe/Entrada
  e o passo a passo do `autorizarPermissoes` (sem o texto cru do erro repetido dez vezes); outros erros são agrupados
  por mensagem. Funções: `nfeRejeitadasHtml`, `nfeErrosHtml`, `_nfeAgrupa`.
- **Editar e apagar conjuntos, inclusive os da planilha (v303)** — em ⚙️ Conjuntos e custo cada linha tem ✏️ e 🗑.
  O lápis abre a edição de máquina, implemento (listas montadas pelo uso real nos conjuntos: plantadeira/plataforma
  entram como implemento) e tipo de operação. Mudar máquina ou implemento renomeia: para um conjunto montado o
  registro vira o nome novo; para um da CUSTO OPERAÇÃO o app cria o conjunto novo (`c:`) com os mesmos números e
  **oculta** o antigo (`ov:` com `oculto:true`), porque a linha da planilha não é apagada pelo app. As operações do
  talhão e as recomendações em rascunho que usavam o antigo passam para o novo. 🗑 exclui o montado ou oculta o da
  planilha (confirmação; as operações que o usavam voltam à sugestão automática). Os ocultos ficam numa lista
  "Conjuntos ocultos da planilha" embaixo da tabela, com ↩ restaurar. Correção: escolher de novo um conjunto para
  uma operação cujo registro tinha sido apagado não "pegava" (`del` antigo ficava no merge).
- **Conjunto como modelo da operação (v302)** — em **⚙️ Conjuntos e custo**, "Montar conjunto" escolhe a
  **máquina** e o **implemento** no cadastro do módulo Máquinas (ou "outra… digitar"); escolher a máquina já preenche
  L/h e R$/HM do cadastro. Cada conjunto ganha um **tipo de operação** (Pulverização, Plantio, Adubação/Correção,
  Colheita, Preparo de solo, Outra) — coluna nova na tabela; quando não escolhido, o app adivinha pelo nome e mostra
  com "?". A sugestão automática de conjunto da operação usa esse tipo (herbicida → Pulverização, semente → Plantio…)
  antes da busca por palavra no nome. Tudo o que antes ficava só no aparelho sobe para a aba **CONJUNTOS APP**
  (payload `__conjunto`): conjuntos montados (`c:`), edições de largura/velocidade/eficiência/L/h/R$/HM/operação dos
  conjuntos da CUSTO OPERAÇÃO (`ov:`, só o que mudou) e o conjunto escolhido em cada operação do talhão (`op:TL|P3`).
  Os dados antigos do aparelho são migrados e enviados na primeira abertura (`conjMigrar`). Na **recomendação** e na
  **execução do Campo** o select mostra primeiro os conjuntos do tipo da operação e, embaixo, o rendimento
  ("🚜 ≈ 12,2 ha/h · ~6,5 h para 80 ha") — a linha vai para o PDF, para a leitura da recomendação enviada e para o
  texto do WhatsApp. Trocar o conjunto na recomendação atualiza a operação no planejamento (fonte única); no Campo,
  o conjunto da recomendação enviada vem pré-selecionado. Correção no redesenho parcial: um `select` cuja lista de
  opções mudou de estrutura (optgroup) ficava vazio depois de editar outro campo da mesma tela.
- **Todas as máquinas na aba MÁQUINAS APP (v301)** — antes a aba só recebia as máquinas editadas no Cadastro; as da
  CUSTO OPERAÇÃO e das notas ficavam só em memória. Agora o primeiro abastecimento ou OS de uma máquina já a grava na
  aba (`maqRegistrar`) e o Cadastro tem o botão **"Enviar as N que faltam para a planilha"** (`maqRegistrarTodas`).
- **Etiquetas separadas (v300)** — dois botões: **Etiquetas WhatsApp** (um QR do WhatsApp por máquina, só aparece com
  o número salvo) e **Etiquetas App** (um QR `MAQ:<id>` por máquina). Cada PDF tem um QR grande por máquina, três por
  linha. `maqEtiquetas(modo)`.
- **Abastecimento pelo WhatsApp, sem app (v299)** — em Cadastro de máquinas informa-se o **número de WhatsApp**
  que recebe os abastecimentos (vai para a aba CONFIG APP, chave WHATSAPP MAQUINAS, e fica no aparelho; nunca no
  código). As etiquetas ganham um **QR do WhatsApp**: a câmera comum do celular abre a conversa com a mensagem pronta
  "ABASTECIMENTO · máquina [m:id] / Horímetro / Litros / Origem"; o operador preenche e envia. No escritório,
  Abastecimento → **📥 Importar do WhatsApp**: escolhe a conversa exportada (.txt, Android ou iPhone) ou cola as
  mensagens; o app entende ABASTECIMENTO, HORÍMETRO (só leitura) e MANUTENÇÃO (vira OS corretiva aberta), reconhece a
  máquina pela etiqueta `[m:id]` ou pelo nome, mostra a prévia (🟢 pronto, 🟡 falta dado com campos para corrigir,
  ✔️ já importado) e grava tudo de uma vez; cada mensagem vira um id `wa:` e reimportar não duplica. Consumo passa a
  contar entre **enchimentos** (leitura de horímetro só marca horas). Funções: `maqWhats`, `maqWaLink`, `waParse`,
  `waInterpreta`, `waImportHtml`, `waGravar`.
- **Custo-hora real no custo do talhão (v298)** — em **Resultados**, cada operação que tem início e fim registrados
  no Campo e uma máquina com custo-hora real (módulo Máquinas) passa a custar **horas × R$/h real**; as outras seguem
  pelo planejado da CUSTO OPERAÇÃO. Coluna nova **Máquinas** (com "real N/M op." e o planejado no título), KPI de
  custo com a contagem, ficha do talhão com "Máquinas/ha … real …". No Painel da frota e no PDF da máquina, as
  **horas por talhão** vindas do Campo. O consumo e o custo-hora passam a usar o **método do tanque cheio**: o que
  entrou depois da primeira leitura do horímetro é o consumido no período (o primeiro enchimento não conta como
  consumo). Funções: `maqDeConjunto`, `maqHorasPorTalhao`, `opMaqReal`, `custoMaqRealSeq`, `custoMaqRealTalhao`.
- **Conjuntos planejados também no módulo Máquinas (v297)** — a tela Máquinas do Planejamento (conjuntos, rendimento,
  L/h, R$/hora e custo por passada) aparece também no módulo Máquinas como **⚙️ Conjuntos e custo**, sem trocar de
  módulo (`VIEW_MOD.maquinas='both'`, `TELA_MODS`), com um aviso ligando ao Painel da frota (o real).
- **Máquinas, parte B (v296)** — **📷 Ler QR pela câmera ao vivo**: abre a câmera e reconhece o QR Code da
  máquina no vídeo (leitor do aparelho ou zxing-wasm; sem câmera ou negada, cai na foto). **Nota de diesel no tanque**:
  na apropriação da NF-e há o destino **🛢️ Tanque de combustível**; ao confirmar, os litros entram no tanque da
  fazenda (entrada com id da nota, reenviar não duplica), o título fica na categoria Combustível e a IA já sugere o
  destino. **Relatórios em PDF**: por máquina (resumo, plano de preventivas, abastecimentos, OS, peças das notas) e da
  frota (custo por máquina, R$/h real × planejado). Funções: `qrScanAbrir`, `qrScanTick`, `maqRelHtml`,
  `frotaRelHtml`, `maqPdf`; `nfeDestManut` aceita `tanque`, `nfeCategoriaManut` → Combustível.
- **Módulo 🚜 Máquinas: abastecimento, manutenção e custo-hora real (v295)** — módulo novo (permissão por usuário
  como os outros) com quatro telas. **Painel da frota** (`#/frota`): um cartão por máquina com horímetro, horas na
  safra, combustível (L e R$), consumo real L/h × planejado da CUSTO OPERAÇÃO, peças e serviços (notas apropriadas +
  ordens de serviço), **custo-hora real × planejado** e a próxima preventiva; alertas de preventiva vencida, OS
  aberta há mais de 7 dias e consumo 20 % acima; KPIs da frota e saldo do tanque da fazenda. **Abastecimento**
  (`#/abastecimento`): máquina pelo nome ou **📷 QR Code** colado nela (`MAQ:<id>`, lido pelo leitor do aparelho ou
  pelo zxing-wasm), horímetro obrigatório (avisa se voltou), litros, combustível, origem tanque/posto com valor,
  operador; ao registrar mostra o L/h desde o último abastecimento e **avisa as preventivas** (faltam X h / vencida);
  entradas no tanque da fazenda e saldo. **Manutenção** (`#/manutencao`): plano de preventivas por horas (a cada
  250 h…) e ordens de serviço **preventiva, corretiva ou reforma** com horímetro, peças, mão de obra e status; OS
  preventiva concluída reinicia o contador do plano. **Cadastro** (`#/maqcad`): máquinas e implementos da CUSTO
  OPERAÇÃO + das notas + novas; horímetro inicial, consumo e custo-hora planejados, tanque, ativa; etiquetas QR em
  PDF. Dados em `OV.maqApp`, `OV.abast`, `OV.osMaq`, sobem pelo lote (`__maqCad`, `__abastecimento`, `__osMaq`) e
  funcionam sem internet. Funções: `maqTodas`, `maqHorimetro`, `abastGravar`, `abastConsumo`, `tanqueSaldo`,
  `planoStatus`, `maqAlertas`, `osGravar`, `maqCustos`, `maqLerQr`, `maqEtiquetas`.
- **Referência de dose da bula na recomendação (v294)** — embaixo da dose de cada insumo aparece **"📖 bula:
  0,03 a 0,05 L/ha"** (faixa cadastrada em Preços → Bulas; "até X" quando só há máxima). Dose **acima da bula** fica
  em **vermelho** (campo e número), com "ACIMA +N%" na linha da bula, aviso no rodapé da tabela ("⛔ 1 dose(s) acima
  da bula …") e toast ao digitar; abaixo da mínima fica âmbar. Produto sem bula mostra "sem bula · cadastrar" e bula
  sem dose mostra "bula sem dose · informar", com link para a ficha. O PDF leva a linha "bula: …" e pinta a dose
  acima de vermelho. Funções: `bulaDoseRef`, `bulaRefHtml`, `bulaDoseCls`.
- **Campo: arredondar por tanque não multiplica mais a dose (v293)** — caso real: dessecação da Roncador, PREMIO a
  0,04 L/ha, 25 ha por tanque = 1 L; com embalagem de 20 L cadastrada na bula, "Arredondar por tanque" subia para meia
  embalagem (10 L) e a dose realizada virava 0,4 L/ha; a recomendação criada do planejamento herdava o 0,4. Agora
  `tankRedondo` só usa a embalagem quando o volume é pelo menos meia embalagem e **nunca mexe mais que 10 % na dose**
  (`TANK_MAX_DIF`); fora disso vale o passo "de balde" (0,5 · 0,1 · 0,01). Volume por tanque digitado que mude a dose
  50 % ou mais avisa na hora ("+900 % do planejado — confira"). Na recomendação, item cuja dose veio ajustada do Campo
  mostra **"📅 planejado 0,04 L/ha (+900 %) · usar o plano"** (`it.plan`, ação `recomDosePlano`) e, se a diferença
  passar de 50 %, um aviso no rodapé da tabela pede conferência antes de aprovar.
- **Fechamento mensal e envio ao contador (v292 — Fase C do Administrativo)** — Financeiro ganhou a aba
  **📅 Fechamento** (produtor + mês). **Checklist** automático: notas sem classificar e em trânsito, títulos vencidos
  sem baixa, pagos sem conta, extrato de cada conta conciliado até o fim do mês, pendências do LCDPR e se o mês
  anterior foi fechado (⛔ impede o LCDPR, ⚠️ é aviso, cada item com link "resolver"). **Resumo** em regime de caixa:
  entradas e saídas por categoria com o mês anterior e variação, resultado, a pagar/a receber em aberto, notas de
  compra e vendas faturadas no mês, saldo de cada conta no último dia. **Gerar documentos** monta o relatório em
  **PDF** (gerado no app), os lançamentos do mês em **CSV** e o **LCDPR do ano até o mês** (.txt; só sem pendências ⛔).
  **📧 Enviar ao contador** manda os três pela planilha (Gmail da conta dela), com o resumo no corpo do e-mail, para o
  e-mail do contador do produtor (ou o contador geral) com cópia ao produtor, e guarda tudo em
  `Financeiro/Fechamentos/AAAA-MM` no Drive; "Só salvar no Drive" guarda sem enviar. O mês fica marcado "Enviado em …"
  e pode ser reenviado (os arquivos são substituídos). `lcdprDados(cpf, ano, ate)` ganhou a data limite. Funções:
  `fechChecklist`, `fechResumo`, `finFechamentoHtml`, `fechRelatorioHtml`, `fechCsv`, `fechGerar`, `fechEnviar`
  (payload `__fechamento`).
- **Conciliação bancária — Banco do Brasil e Sicoob (v291 — Fase B do Administrativo)** — Financeiro ganhou a aba
  **🔁 Banco**: importe o extrato em **OFX** (ou CSV) e o app reconhece a conta pelo número do banco (001 BB, 756
  Sicoob) + conta cadastrada. Cada lançamento vira um cartão: 🟢 *casou com um título* (mesmo valor, vencimento até
  10 dias, mesmo produtor; débito → a pagar, crédito → a receber), 🟡 *escolha o título* (mais de um candidato: nunca
  grava sozinho), ⚪ *lançamento avulso* (sem título: categoria vem das regras da planilha, das regras padrão — tarifa,
  energia, folha, impostos, combustível… — ou do botão 🤖 Sugerir categorias), ⏭ *ignorar* (aplicações e transferências
  entre contas próprias) e ✔️ *já conciliado* (a linha já entrou antes: nunca duplica). **Confirmar** manda tudo de uma
  vez: baixas nos títulos casados e título pago + baixa para os avulsos; o Extrato por conta, o Livro Caixa e o LCDPR
  já enxergam. Mostra **saldo no banco × saldo no app** e a diferença (precisa do saldo inicial com data em Cadastros →
  Contas). Funções: `ofxParse`, `csvBancoParse`, `bancoContaDe`, `bancoCands`, `bancoRegraDe`, `bancoClassificar`,
  `finBancoHtml`, `bancoConfirmar` (payload `__concilia`), `bancoIa` (`__bancoIa`).
- **Caixa de entrada "Notas" com classificação automática por IA (v290 — Fase A do Administrativo)** — o menu
  "Compras" virou **📥 Notas**: cada nota que chega na pasta do Drive aparece como um cartão já classificado pela
  planilha (regras + IA, modelo Claude no Apps Script). Cartão **verde** = a IA reconheceu todos os itens (produto e
  fator do estoque, peça → máquina, material de oficina, benfeitoria, palete/embalagem a ignorar) e o botão
  **✅ Aprovar** confirma em um toque sem abrir a conferência (compra fica *em trânsito* e entra no estoque ao receber;
  venda da produção vai para a aba VENDAS com a cultura que a IA indicou). Cartão **amarelo** = só os itens em dúvida
  ficam para você (botão Conferir, item 🟡). Na conferência, os itens vindos da IA aparecem com a etiqueta **🤖 IA**
  (`NFE_ST.ia`) e uma caixa mostra o motivo e a confiança, com **Refazer com a IA**; a memória do de-para do
  fornecedor continua tendo prioridade sobre a IA, e cada aprovação alimenta essa memória. Notas sem classificação
  têm o link "classificar agora"; com 2+ notas prontas aparece **Aprovar N prontas**. Contratos e Pendências saíram
  do menu e abrem por links dentro de Notas. Funções: `nfeAprovar`, `nfeAprovarTodas`, `nfeIaPedir`, `nfeIaResumo`,
  ramo IA em `nfeItemInicial` (confiança mínima `NFE_IA_MIN` = 0,75). Sem a chave na planilha a IA fica desligada e
  tudo funciona como antes.
- **Venda por cultura, não por empreendimento (v289)** — a colheita de vários talhões vai para um armazém só, então na
  conferência da venda escolhe-se a **cultura** (Soja, Milho, Feijão, Laranja…) e, se souber, a safra (1ª, 2ª ou "não
  sei / as duas"). Em Resultados o preço médio da cultura vale para **todos os empreendimentos** dela (a tela diz
  "vale para FA-SOJA SEQUEIRO, FA-SOJA IRRIGADO…"); o painel Vendas da safra e o estoque de grãos agrupam por cultura,
  e o de-para da balança (Cadastros) passa a apontar para a cultura. Vendas antigas gravadas com o nome do
  empreendimento continuam valendo (o app reconhece a cultura pelo nome). Culturas novas: laranja, arroz, girassol,
  aveia, milheto.
- **Nota de venda reconhecida pelo produto da fazenda (v288)** — uma nota cujos itens são só **soja, milho, feijão,
  laranja** (e sorgo, trigo, algodão, arroz, girassol) é tratada como **venda do produtor** quando é contranota de
  entrada do comprador (tpNF 0 ou CFOP 1xxx/2xxx) ou é emitida por um CPF — mesmo que o produtor ainda não esteja em
  Cadastros → Produtores. A conferência de venda mostra o nome do produtor que veio no XML com o aviso "não
  cadastrado" e o link para o cadastro. A captura da planilha segue a mesma regra (não marca IGNORADA).
- **Financeiro → Vendas só com o controle financeiro e contábil (v287)** — contratos e cargas saem do Financeiro
  (ficam no app da balança). A aba passa a mostrar: **faturado** (notas de venda conferidas), **recebido** (baixas,
  sem compensações), **a receber** (com vencidos) e **adiantamentos a compensar**; tabelas **por comprador** e **por
  produtor** (com link para o Livro Caixa do produtor) e a lista de **títulos a receber em aberto** com o botão
  💳 Receber. Resultados e Cadastros → Balança continuam iguais.
- **Produtor da nota na lista e na conferência (v286)** — em Compras, cada nota a classificar mostra 👤 o produtor
  (destinatário) e a conferência ganha o cartão **Produtor (destinatário)** com o nome do cadastro (Cadastros →
  Produtores), ou o nome do XML quando o CPF/CNPJ não está cadastrado, destacado como "fora da lista de produtores".
- **Apropriação da NF-e: máquina, oficina ou benfeitoria (v285)** — além de insumo (estoque) e peça/serviço → máquina,
  cada item da conferência pode ir para **🧰 Material de oficina** (tipo: ferramenta, consumível, EPI, outro) ou
  **🏗️ Benfeitoria** (nome da obra — galpão, cerca, curral… com memória dos nomes já usados — e tipo: construção,
  reforma, elétrica, hidráulica, outro). O app sugere pela descrição (cimento, telha, arame, tinta, fio… → benfeitoria;
  ferramenta, eletrodo, lixa, luva, EPI… → oficina) e a memória do de-para guarda destino, nome e tipo por item e
  fornecedor. O banner da nota ganhou **Tudo → máquina / oficina / benfeitoria**. Nada disso entra no estoque: vai
  para a aba MANUTENÇÃO MÁQUINAS com a coluna **DESTINO**. O título a pagar da nota recebe a categoria
  **Benfeitorias** quando a obra vale mais que o resto, senão **Manutenção**. A tela Máquinas → "Manutenção e
  benfeitorias" agrupa por máquina, 🧰 Oficina e cada 🏗️ benfeitoria; o CSV ganhou a coluna Destino.
- **Painel do Campo só com parâmetros operacionais (v284)** — saíram os cartões financeiros (Insumos aplicados ·
  custo real, Grãos em estoque e Vendas da safra). Esses números continuam em Resultados, Relatórios e Financeiro.
- **Mapa: experimentos ocultos por padrão (v283)** — o mapa volta a mostrar só os talhões com a cor do semáforo. Os
  experimentos aparecem apenas quando a pessoa pede: na ficha do talhão, cada experimento tem **👁️ Mostrar no mapa**
  (vira 🙈 Ocultar), e há **mostrar todos** / **ocultar do mapa**. O escolhido é desenhado tracejado na cor dele, com
  etiqueta e balão (Ficha do talhão · Experimentos · Ocultar), e continua visível ao redesenhar o mapa até ser ocultado
  ou o app ser fechado.
- **Mapa: experimento só no contorno (v282)** — a faixa de referência aparece como linha tracejada grossa na cor
  escolhida, **sem preenchimento**, com uma etiqueta pequena embaixo do nome do talhão; a cor do semáforo do talhão
  (verde, amarelo, vermelho) continua à vista. Tocar dentro da faixa abre a ficha do talhão; tocar na linha abre o
  balão do experimento.
- **Mapa: experimento que cobre o talhão (v281)** — o balão do experimento ganhou **📋 Ficha do talhão** ao lado de
  🧪 Experimentos: quando a faixa de referência cobre o talhão inteiro, o toque cai no experimento e a ficha do
  talhão continuava inacessível pelo mapa.
- **Estoque de grãos com valor estimado (v280, fase 6B)** — a aba *Estoque* da balança (sacas colhidas na recepção e
  expedidas, por safra e cultura) chega ao app em `pesagem.estoque`. Por cultura do app: **em estoque** = colhido −
  vendido, **comprometido** = saldo dos contratos, **disponível** = estoque − comprometido. Valor estimado pelo
  **preço médio das vendas da safra** (aba VENDAS); sem nota da cultura, pelo preço médio contratado; sem contrato,
  pelo preço orçado — a tabela diz qual foi usado. Aparece em **Resultados → Vendas da safra** (tabela "Estoque de
  grãos"), como KPI em **Financeiro → Vendas** e como card no **Painel do Campo**. Não entra na margem nem na DRE. O
  de-para em Cadastros → Balança lista também as culturas da aba Estoque.
- **Balança (Pesagem v2) — contratos de venda e cargas (v279, fase 6A)** — a planilha do Planejamento lê, só para
  consulta, a planilha do app da balança (abas *Contratos*, *Pesagem* e *NFAs_Emitidas*) a cada 10 min e manda ao
  app na chave `pesagem`. **Cadastros → ⚖️ Balança**: link da planilha (vazio = a planilha procura sozinha) e o
  **de-para produto da balança → cultura do app**. **Financeiro → 🌾 Vendas**: contratado, entregue na balança,
  faturado (notas conferidas) e saldo a entregar com valor previsto; tabela de contratos (comprador, produto →
  cultura, preço por saca, contratado/entregue/saldo/faturado em sacas, status) e, tocando no nº, as cargas
  (data, placa, kg, NFA, nota conferida / a conferir / sem NFA). Os **XML das NFAs** emitidas pela balança entram
  sozinhos na captura de 15 min como "Venda do produtor". Em **Conferir venda** o contrato e a carga (ticket) vêm
  sugeridos pelo nº da NFA, a cultura pelo de-para, e a tela compara o preço da nota com o do contrato e o peso da
  balança com o da nota. A aba VENDAS ganha CONTRATO e TICKET. **Resultados → Vendas da safra** mostra também os
  contratos por cultura (contratado, entregue, saldo, R$/sc contratado); o preço real continua vindo só das notas.
- **Experimento: área de referência marcada com o celular (v278)** — em *Nova Ação* do talhão (Mapa → toque no
  talhão, ou Campo) o item **🧪 Experimento** abre a tela `#/experimento/<talhão>`: um sub-limite **dentro do talhão**
  para faixa de variedade, teste de produto, dose ou testemunha. Só referência: não muda a área do talhão, o estoque
  nem a demanda; pode haver vários no mesmo talhão, inclusive sobrepostos. Dois jeitos de marcar: **📍 Marcar cantos**
  (vai a cada canto e toca em Marcar; também dá para tocar no mapa e arrastar os pontos numerados) e **🚶 Caminhar o
  contorno** (Iniciar/Pausar/Continuar: um ponto a cada 3 m, só com precisão até 15 m; parado não grava). A tela
  mostra o limite do talhão, a posição do GPS com a precisão (vermelho quando fraca — pede confirmação antes de
  marcar), nº de pontos, área em ha e aviso de **ponto fora do limite**. Formulário: nome, tipo, data, cor (sugere
  uma ainda não usada no talhão) e observação. Mínimo 3 pontos. Sem internet o mapa não aparece, mas o GPS continua
  marcando. Depois: polígono tracejado na cor escolhida no **Mapa** (tocar mostra nome, tipo, ha e link), seção
  **🧪 Experimentos** na ficha do talhão (ver, editar, baixar **KML** para o monitor da máquina, remover), evento na
  Timeline, e na **Recomendação** o seletor **Área de referência** preenche a área a aplicar com os ha da faixa (o
  cartão e o PDF mostram o experimento). Fica em `OV.experimentos` e sobe para a aba **EXPERIMENTOS APP** quando o
  Code.gs tiver o ramo `__experimentos` (até lá funciona só no aparelho).
- **Venda de grãos pela nota fiscal (v277 — fase 5 do financeiro)** — a planilha reconhece a nota de **venda do
  produtor** (emitida pelo CPF/CNPJ de um produtor cadastrado) e a **contranota de entrada** do comprador
  (`tpNF` 0 com o produtor como destinatário): ficam em Compras com a etiqueta *Venda do produtor* e o botão
  **🌾 Conferir venda** (nada entra no estoque). A tela mostra comprador, produtor, parcelas e os itens em **kg
  (padrão)**, **sacas de 60 kg** e **toneladas** (T/TON, SC, @ são convertidos), com R$/sc; sugere a **cultura do
  app** pela descrição (soja, milho, sorgo…) e a safra. Se o comprador já tinha **adiantamento** recebido (título a
  receber com categoria Adiantamento, pago), dá para marcar o que esta nota quita: vira uma baixa especial
  (conta 999, etiqueta *compensação*) que **não** entra no extrato nem no Livro Caixa. Ao confirmar: aba
  **VENDAS**, títulos **a receber** (categoria Venda de grãos) com as parcelas do XML, e o **preço médio por saca
  passa a ser o preço real** em Resultados (painel *Vendas da safra*; o preço digitado no talhão continua
  valendo se existir) e no Painel do Campo (card *Vendas da safra*). "Não é venda" volta para a conferência
  de compra; a planilha aceita desfazer (`__nfeVenda {desfazer:true}`).
- **Peças e serviços apropriados por máquina (v276)** — na conferência da NF-e cada item tem um terceiro caminho
  além de "produto do app" e "ignorar": **🔧 Peça ou serviço → máquina**. O item não entra no estoque; vira uma
  linha na aba **MANUTENÇÃO MÁQUINAS** (data, fornecedor, NF, máquina, tipo do gasto, item, quantidade, valor real
  com frete e impostos, produtor). O app **reconhece** a nota de peças pelo nome do fornecedor (máquinas, peças,
  implementos, serviços, oficina, pneus, posto…), pela descrição dos itens (filtro, óleo, rolamento, correia,
  pneu, mão de obra, revisão, frete…), pelo CFOP de serviço/conserto e pela memória do de-para; mostra o aviso
  "Parece nota de peças ou serviços" com o botão **Apropriar a nota inteira** (máquina da última compra desse
  fornecedor já sugerida) e deixa trocar item a item (rádio Insumo × Peça/serviço, máquina com lista dos
  conjuntos + "outro bem" digitável, tipo do gasto: peça, pneu, óleo, serviço, combustível, frete, outro).
  O de-para memoriza destino, máquina e tipo (colunas DESTINO · MÁQUINA · TIPO GASTO). Nota só de peças gera o
  título do Financeiro com categoria **Manutenção**. Tela **Máquinas** ganha o painel **🔧 Manutenção na safra**
  (total por máquina, por tipo, lista e CSV) — só informação, o R$/ha das operações continua pelo R$/HM. Notas
  **ignoradas** podem ser listadas em Compras ("Ver as N notas ignoradas") e reabertas com **Reabrir e conferir**.
  Funções: `nfeDetectaPecas`, `nfeTipoMaqGuess`, `nfeMaqUltima`, `maqListaManut`, `nfeItemValor`, `manutPainelHtml`,
  `exportManutCsv`, `nfeIgnoradasHtml`, `nfeReabrirConferir`.
- **Livro Caixa Digital do Produtor Rural (v275, fase 4 do Financeiro)** — segmento **📒 Livro Caixa** no
  Financeiro: escolhe produtor e ano, mostra as **pendências** que travam a geração (com link para resolver), o
  **resumo mensal** (Q200) e os **lançamentos** (Q100, com filtro por mês), e gera o arquivo
  `LCDPR_<CPF>_<ano>.txt` + um **CSV de conferência** para o contador. Um lançamento por **baixa** (valor que saiu
  ou entrou na conta; conta "Caixa" vira 999 = numerário em trânsito; título a receber = receita, a pagar =
  despesa, categoria "Adiantamento" = tipo 3). O leiaute inteiro fica em `LCDPR_LEIAUTE` (versão 1.3 como
  conhecida — **confira o primeiro arquivo com o contador**). Cadastros ganham os campos do leiaute: produtor
  (endereço, UF, código IBGE do município, CEP, telefone, e-mail, forma de apuração), imóvel (CAEPF, inscrição
  estadual, endereço, código IBGE, CEP, código só números), conta (nº do banco, país), **contrapartes** do imóvel
  (condômino, arrendante, parceiro, comodante) e o **contador** (um para todos, na CONFIG APP). Ao gerar, o app
  carimba "LCDPR GERADO <CPF> <ano>" na CONFIG APP. Detalhes em `docs/LCDPR.md`. Funções: `lcdprDados`,
  `lcdprTxt`, `lcdprCsv`, `finLivroHtml`, `lcGerarTxt`.
- **Baixa na conta do produtor e extrato (v274, fase 3 do Financeiro)** — o botão "Pago" virou **💳 Baixar**:
  registra data, **conta do produtor** (só as dele; com uma só, já vem escolhida), valor pago (vem com o saldo),
  juros/multa (já dentro do valor pago, informado à parte), desconto, observação e **comprovante** (foto reduzida
  ou PDF, para a pasta Financeiro/Comprovantes ao lado da planilha). Abatido do título = valor pago − juros +
  desconto; saldo = valor − Σ abatidos; o título fica ABERTO / **PARCIAL** / PAGO (pagamento em várias baixas é
  permitido). Cada título mostra "▸ N baixa(s)" com a lista (conta, valores, link do comprovante, excluir; excluir
  recalcula o status). Títulos marcados "pago" na v273 sem conta aparecem como **Pago · sem conta** com o botão
  **Completar baixa**. Os cards do Financeiro passam a somar o **saldo** dos títulos. Segmento **🏦 Extrato por
  conta**: movimentos (baixas) por conta, produtor e período, com entrada/saída e **saldo corrente** a partir do
  saldo inicial da conta (campos novos Saldo inicial e Data do saldo em Cadastros → Contas); **⬇ CSV do período**
  com uma linha por baixa (data, conta, produtor, fornecedor, documento, chave da NF-e, valores, comprovante).
  Funções: `finBaixarAbrir`, `finBaixaFormHtml`, `finBaixaSalvar` (`__finArquivo` + `__baixa`), `finBxDel`,
  `finSaldo`, `finAplicaStatus`, `finMovimentos`, `finExtratoHtml`, `exportFinExtratoCsv`.
- **Financeiro: cadastros e títulos a pagar (v273, fase 2 do Financeiro)** — no módulo Administrativo, a tela
  **Financeiro** substitui o Fluxo de Caixa local (o caderno no aparelho foi aposentado; `#/fluxocaixa` abre o
  Financeiro). Os dados vivem na planilha (chave `financeiro` do pacote: abas PRODUTORES, IMÓVEIS RURAIS, CONTAS
  BANCÁRIAS e TÍTULOS), só para quem tem o módulo Administrativo.
  - **Títulos de nota fiscal nascem sozinhos**: ao confirmar a nota em Compras, a planilha relê o XML e grava um
    título por parcela do bloco de cobrança (vencimento, valor, forma de pagamento, fornecedor, produtor
    destinatário). Nota sem parcelas vira 1 título com vencimento igual à emissão e a observação "confirmar".
    Nota cancelada cancela os títulos em aberto; remessa de entrega futura não gera título (o dinheiro é da nota
    de faturamento). O app lê as parcelas no XML (`nfeLerXml`: `dups`, `pag`), mostra na conferência
    ("Pagamento: 3 parcelas · boleto") e manda junto no `__nfeClassifica` como reserva.
  - **Tela Financeiro** (`V.financeiro`): cards A pagar em aberto, Vencidos, 7 dias e 30 dias; chips de situação;
    busca; filtros por produtor e mês; lista por vencimento com dias de atraso; **Novo título** manual (recibo,
    folha, energia, arrendamento, venda…); editar; **✔ Pago** (só a data; conta bancária, juros e desconto entram na
    fase 3); reabrir; cancelar título de nota; excluir manual. Gravação `__titulo` (`finPost`), idempotente pelo ID.
  - **Tela Cadastros** (`V.cadastros`, só ADMIN): produtores (CPF, nome, e-mail do contador, imóvel padrão),
    imóveis rurais (código, CAD ITR, município, exploração, produtor, participação %, fazenda do app) e contas
    bancárias. Gravação `__cadFin`. Os CPFs da aba PRODUTORES também valem para a captura de NF-e.
  - O card do Administrativo no Início avisa títulos vencidos e os que vencem em 7 dias.
- **Custo real no estoque e R$/ha realizado (v272, fase 1 do Financeiro)** — o custo de cada produto passa a vir
  do que foi pago nas notas, não só do preço de referência da planilha. `custoMedioCalc` monta, por produto, a
  linha do tempo: **estoque inicial** da safra (valor = custo inicial digitado na tela Estoque → senão o preço da
  **última nota** do produto → senão o preço de referência, marcado `ref.`), **entradas** (compras e NF-e com o
  preço pago: custo real com frete e impostos) e **saídas** (operações concluídas, TS feito e recomendações
  avulsas aprovadas), em ordem de data. Cada entrada recalcula o **custo médio ponderado**; cada saída sai pelo
  custo médio **do dia da aplicação** (`custoSaidaOp`), e o número não muda quando chega nota nova depois.
  Onde aparece: **Estoque** (colunas Custo inicial, Custo médio e Valor saldo a custo real; KPI com a referência
  embaixo; relatório PDF), **extrato do produto** (R$/un de cada entrada, custo de cada saída), **Relatórios →
  Uso de produtos** (Custo real ao lado da Referência, na tela, no CSV e no PDF), **ficha do talhão** (Realizado ·
  custo real R$/ha) e **Painel do Campo** (card Insumos aplicados · custo real). A tela **Resultados** passa a
  valorar o realizado pelo custo médio (`custoInsumoRealSeq`). O custo inicial digitado vai para a coluna
  **CUSTO INICIAL** do PORTIFÓLIO (edição `custoIni`, mesmo caminho do EM PEDIDO). As saídas enviadas à planilha
  (`__saida`) levam o `custo` de cada item, e o razão MOVIMENTAÇÃO ESTOQUE ganha as colunas VALOR UNIT e VALOR TOTAL.
  Tudo é calculado no app a partir do que já está sincronizado; a DRE continua a preço de referência.
- **Relatórios → Aplicações no período (v271)** — relatório para lançar as aplicações no sistema externo (Agro1):
  escolha **De / Até** (e, se quiser, fazenda e talhão) e o app lista, **por talhão, uma ficha por operação
  realizada** com os dados da tela "Aplicação de Insumos" (data da aplicação, operação, tipo, cultura, área aplicada,
  operador, máquina, vazão, tanque, nº de tanques, calda total, horário, estádio, alvo, observação) e, embaixo,
  os insumos daquela operação (tipo do item, item, unidade, área, dose/ha, total). Entram operações concluídas ou
  parciais do Campo (cada etapa vira uma ficha com a própria data), TS feito e recomendações avulsas aprovadas;
  aplicações sem data são avisadas e não entram em período nenhum. Botões **CSV** (uma linha por insumo, com os
  dados da operação repetidos) e **PDF**. Depois de lançar, **"Marcar como lançado até dd/mm"**: o próximo período
  já começa no dia seguinte e as fichas antigas ficam com o selo "✓ lançado". A marca e o período ficam só no
  aparelho (`localStorage`, chave `planejamento_agro1_rel`). Funções: `agro1Todas`, `agro1Filtradas`,
  `aplicacoesPeriodoHtml`, `exportAplicacoesCsv`, `exportAplicacoesPDF`.
- **Conserto: NDVI do talhão em foco não aparecia no mapa (v268/v269)** — os tiles WMS em EPSG:3857 com a `GEOMETRY`
  do talhão vinham vazios (recorte em lat/lng) ou com erro (recorte em metros, v268), embora a legenda e os percentis
  (GetMap em CRS:84) funcionassem. Na v269 a camada em foco deixou de ser tiles: é **uma imagem** pedida do mesmo jeito
  das estatísticas (`ndviFocoImagem`: GetMap em CRS:84, recortada no limite, 5 m por pixel, cores das 6 faixas) e
  colocada no mapa como `L.imageOverlay` na caixa do talhão. Erro do Copernicus vira aviso com a resposta dele.
- **Plantio com vários materiais: PDF/WhatsApp/quadro em sacos e sementes por ha (v267)** — a unidade **Sc60M** (saco
  com 60 mil sementes) e variações ("SC 60 MIL", "60M", "5MM") passam a ser lidas (`semPorUn`, rótulo `sc`/`bag`); a
  tabela de materiais mostra área, sc/ha, sacos, sementes/ha e sementes por metro de cada um. Semente de cada
  material: população informada × ha ÷ sementes por saco; sem população e com uma linha do material no plano, vale o
  total da linha (dose × área do talhão, a convenção da dose "equivalente"). Sementes não aparecem mais entre os
  "Fertilizantes e líquidos". `plBl` dá o plural certo (bags / sc / sacos).
- **Plantio com vários materiais no mesmo talhão (v266)** — no cartão da operação de plantio (Campo → 🌱 Recomendação
  de plantio) entra o bloco **🌽 Materiais no talhão**: cada linha é um híbrido/cultivar (sementes do portfólio) com os
  hectares que ocupa; "＋ Outro material" adiciona, e o app avisa quando a soma não bate com a área do talhão. A
  população é a mesma para todos; a semente de cada material é calculada pela sua embalagem. Fica em `rl.sems`
  (REALIZADO APP, sincroniza). Entra no quadro, no WhatsApp, no PDF do plantio e na página do operador (um card de
  baixa por material, `pl.ms`); a recomendação criada da operação ganha uma linha de semente por material com a área.
  Na Recomendação (direta ou do plano), toda linha de semente tem o campo **ha** (vazio = talhão inteiro): total,
  retorno e baixa usam a área da linha; o cartão mostra a soma dos materiais. O planejamento (demanda) continua com a
  semente do plano — ajuste lá se quiser comprar os dois materiais.
- **Recomendação: máquina escolhida da lista (v265)** — o campo "Máquina / conjunto" do cartão virou uma lista com os
  conjuntos da aba Máquinas (mais "✏️ Outra (digitar)…" para drone, avião, terceiro). Na recomendação direta, ao
  escolher o primeiro insumo o app sugere o conjunto pela classe (pulverizador para defensivos, adubadora para
  fertilizantes, plantadeira para semente, distribuidor para corretivo), igual ao planejamento; a recomendação vinda de
  uma operação continua trazendo a máquina do plano.
- **Conserto: recomendação direta não guardava os insumos (v264)** — desde a v234 (tela Receber nota), o tratador de
  mudanças da tela Receber pegava qualquer campo `data-recf`/`data-reci` da página e parava ali; a Recomendação usa os
  mesmos atributos, então produto, dose, nome, área etc. digitados no cartão não eram salvos e "Enviar por WhatsApp"
  respondia "Adicione ao menos um produto". Agora esses tratadores só valem na tela Receber (`emReceber`).
- **Chuva da estação meteorológica, pela planilha do Monitor de Irrigação (v262/v263)** — com a linha **PLANILHA IRRIGACAO**
  (link da planilha do app de irrigação) na aba CONFIG APP — o Code.gs procura e grava o link sozinho na primeira
  sincronização (v263) —, o puxar traz `chuva_est`: a chuva diária da aba CLIMA
  (estação Ecowitt da fazenda; dias sem leitura preenchidos pela estação do INMET da aba CLIMA INMET; fazenda sem
  estação = chuva estimada pelo modelo, marcada). A tela **Chuva** ganha o painel 🌦️ Estação meteorológica (7 dias,
  30 dias, mês, acumulado; meses recolhíveis com os dias de chuva e a fonte), por fazenda (seletor); o pluviômetro
  manual continua abaixo. O Painel do Campo mostra **Chuva · 30 dias 🌦️** da estação quando há dados (toque abre a tela
  Chuva); sem estação, continua o registro manual. `chuvaEst`, `chuvaEstDias`, `chuvaEstFazKey` (casa o nome da fazenda
  da irrigação com FA/FE).
- **Inserir operação mesmo com operações finalizadas (v261)** — no Talhão (Planejamento), o ＋ de "Inserir operação"
  passa a funcionar quando a safra já tem operação em execução ou concluída: a nova operação entra **no fim da
  lista** (não no meio), para os slots das executadas não mudarem de lugar na planilha — a chave da baixa no estoque,
  das recomendações e do realizado é o slot. Reordenar e excluir continuam travados nessa situação. Depois de
  inserir: renomear, definir o DAE e adicionar os insumos; ao sincronizar, a aba do talhão ganha o bloco novo.
- **Quadro de operações: finalizadas mostram o que foi baixado e o manejo aplicado (v260)** — na janelinha do cartão
  (`oqPopOpen`), operação concluída ou parcial troca a tabela de doses previstas por **📦 Produtos baixados** (produto,
  dose real = volume ÷ área aplicada, volume baixado; TS marcado; se a baixa já foi para a planilha) e **🧑‍🌾 Manejo
  aplicado** (área aplicada com parcial/transpasse, etapas, data, operador, máquina e, quando houve recomendação
  aprovada ligada à operação: nome, aprovação, tipo de aplicação, alvo, estádio, calda, condições, retorno do
  operador; eficácia avaliada na mistura). `oqAplicadoHtml`. Operações abertas continuam com o previsto.
- **Painel do Campo: card Área plantada (v259)** — % da área da fazenda escolhida cujo plantio está finalizado
  (`areaPlantadaResumo`): talhão conta quando a **recomendação de plantio (semente) foi aprovada** ou a operação com
  semente foi concluída no Campo — a mesma regra que define o dia 0 do DAE (`plantioRealDe`). A área é a do talhão;
  plantio parcial ou recomendação aprovada com área menor contam a área feita. Mostra ha plantados de ha totais e o
  nº de talhões; "n parcial" quando há plantio em andamento parcial.
- **Mapa: ferramentas encolhidas num botão (v258)** — os botões Importar arquivos, Importar pasta, ☁️ Drive, 📍 Seguir,
  🛰️ NDVI e 🏷️ nomes saem da barra e ficam dentro de **🧰 Ferramentas ▾**: um toque abre a lista (seleção), outro
  toque, tocar fora ou escolher uma opção fecha (`mapaToolsToggle`). O seletor de Fazenda continua à vista. Os botões
  são os mesmos de antes (mesmos `data-act`), só mudaram de lugar.
- **Contorno sem talhão (v257)** — contorno importado para um talhão que foi apagado ou mudou de código na planilha
  continua desenhado (rótulo "· sem talhão"); antes tocar nele dava "Talhão não encontrado". Agora abre uma folha
  curta (código, nome, área, arquivo) com **🗑️ Remover limite**, e a lista abaixo do mapa ganha a linha
  "⚪ Contorno sem talhão" com Ver/Remover. Esses contornos não entram na contagem nem no filtro de fazenda.
- **Remover limite pela ficha do talhão (v256)** — tocar num contorno no Mapa abre a ficha do talhão; ela ganhou o botão
  **🗑️ Remover limite** (com confirmação) e mostra o arquivo de onde o contorno veio. Serve para tirar um polígono que
  está no lugar errado sem precisar achar o talhão na lista. A remoção é a mesma da lista (`limRemover`: marca `del`
  em `OV.limites`, sobe para `LIMITES APP`, vale para todos os aparelhos) e dá para desfazer em **↩️ Restaurar**.
- **☁️ Drive também na importação do XML da NF-e (v255)** — ao lado de "📄 Importar XML da NF-e" (Adm → Entradas), o
  botão **☁️ Drive** lista os `.xml` da pasta **NFe** do Drive (a da `CONFIG NFE → PASTA NFE`, com Entrada · XML ·
  Rejeitados), mais novos primeiro; escolhe-se um e a conferência abre igual à do arquivo do aparelho
  (`nfeImportarArquivo`). Exige o token da NF-e no aparelho ou login de administrador (mesma regra das ações da NF-e).
  A folha do Drive virou genérica (`driveOpen(tipo)`, `DRIVE_TIPOS`): contornos (vários, Shapefile puxa companheiros)
  e nfe (um por vez).
- **☁️ Drive: importar contornos da pasta do Google Drive (v254)** — no Mapa, o botão **☁️ Drive** abre uma folha
  com os arquivos da pasta **Contornos** (criada ao lado da planilha, no Drive da dona; ou a pasta indicada em
  `CONFIG APP → PASTA CONTORNOS`), incluindo subpastas. Marque os arquivos (KML, KMZ, GeoJSON, ZIP, Shapefile; marcar
  o `.shp` traz o `.dbf`/`.prj` junto) e toque em **Importar**: a planilha entrega o conteúdo (`doGet`
  `acao=drive_lista` / `acao=drive_arquivo`, base64) e a leitura segue igual à do botão "Importar arquivos"
  (`limImportFiles`), com a conferência talhão a talhão antes de salvar. Resolve o celular (iPhone/Android), onde o
  seletor de arquivos não mostra o Drive. Precisa do `Code.gs` v254 publicado; funciona com login do Campo/Adm, com o
  token da NF-e ou quando o login não é exigido.
- **Características agronômicas da cultivar vindas do RNC (v252)** — a ficha da cultivar (Catálogo → Cultivares) ganhou
  o bloco **Características (registro no RNC)**: **Tecnologia** (evento de transformação genética traduzido para o nome
  comercial quando dá: I2X, IPRO, Enlist E3, Conkesta E3, RR2, RR, milho Bt…; "convencional" quando não há evento),
  os **descritores** do relatório de registro (cor da flor, tipo de crescimento, cor da pubescência, cor do hilo,
  reação à peroxidase… em soja; ponta da folha, pendão, espiga… em milho; panícula, arista… em sorgo), **situação**,
  **data e validade do registro** e as **Regiões de adaptação (REC)** por UF. Os dados vêm do arquivo
  `agrofit/rnc_det.json`, colhido pela ação mensal (`scripts/rnc_build.py`) na consulta pública do CultivarWeb,
  **só para soja, milho e sorgo**, das cultivares mais novas para as mais antigas, até `RNC_DET_CAP` por rodada
  (padrão 1500; cada cultivar leva ~1 s). Cultivar ainda sem colheita mostra um aviso. **Grupo de maturação e ciclo
  não constam no RNC** — continuam pelo botão "Buscar na web".
- **🔔 Avisos na barra de cima (v253)** — sino com contador (vermelho quando há atraso, laranja quando só há coisa
  para conferir) que abre a folha *Avisos* com três grupos, calculados no aparelho (`notifItens`): **Aguardando
  conferir para finalizar** (recomendações com retorno do operador esperando aprovação + operações parciais),
  **Operações em atraso** (data passada, não encerradas) e **Operações da semana** (até 7 dias ou em andamento).
  Cada item leva ao Campo do talhão ou à Recomendação. Respeita a fazenda escolhida; atualiza a cada tela
  (`notifAtualiza` no `route`). Opção **Avisar no aparelho**: notificação do navegador, 1 vez por dia ao abrir o app,
  só quando há algo para conferir ou em atraso (precisa da permissão do navegador; sem servidor, só com o app aberto).
- **Seletor de Fazenda também na Recomendação e na Timeline (v251)** — mesma escolha compartilhada. Recomendação:
  talhões do seletor e cartões só da fazenda; Timeline: talhões, eventos e cartões por talhão só da fazenda (eventos
  sem talhão continuam). Trocar a fazenda numa rota com talhão (`#/recomendacao/<id>`, `#/timeline/<id>`) volta
  para a visão geral, porque o talhão pode ser de outra fazenda.
- **Seletor de Fazenda também no Painel do Campo e no Mapa (v250)** — a mesma escolha do quadro (`oqFaz`, guardada no
  aparelho) vale nas três telas (`fazSelectHtml`, `fazOk`, `fazTalhoes`). No Painel filtra os indicadores (operações,
  monitoramentos, chuva, stand, recomendações, talhões com atividade) e a atividade recente; no Mapa, a lista de
  talhões, os limites desenhados e o enquadramento. Registros sem talhão (ex.: chuva geral) continuam aparecendo.
- **Catálogo → Cultivares com cadastro do RNC (v249)** — a ficha da cultivar deixou de mostrar os números do SIGEF
  (campos de produção, estados, safras, área) e passou a mostrar o **cadastro**: nº de registro no RNC, mantenedor e
  tipo de registro, vindos da consulta pública do CultivarWeb (`scripts/rnc_build.py`, roda na ação mensal depois do
  SIGEF: lê as ~384 páginas da lista, casa pelo nome da cultivar e grava `rnc:{n,m,t}` em `cultivares.json`). A lista
  e a folha de escolha mostram "RNC nº · mantenedor". Características agronômicas (GM, ciclo, tecnologia) não existem
  em base aberta — o botão *Buscar na web* procura "<cultivar> características". Se a consulta pública mudar, a ação
  mantém o arquivo anterior e a ficha avisa "não encontrado na consulta pública".
- **Unidade do produto: a planilha manda (v248)** — a unidade vem da coluna **UN** da aba **PORTIFÓLIO**; quando ela
  está preenchida, a lista de Preços é ajustada para a mesma unidade (antes era o contrário: a lista de Preços
  "mestra" sobrepunha a planilha, e mudar na planilha não aparecia no app). Só quando o PORTIFÓLIO não tem unidade é
  que a da lista de Preços vale (`mergePrecosProdutos`, `_unSheet`). *Compras registradas → por produto* mostra a
  unidade **atual** do produto (a gravada em cada compra é histórico).
- **Quadro de operações → faixas que encolhem (v247)** — *Filtros + legenda* e *Linha do tempo* viraram duas faixas
  recolhíveis (`details.oq-fold`); o cabeçalho de cada uma resume o conteúdo mesmo encolhida (filtros escolhidos ·
  "hoje dd/mm · N atrasada(s) · N nos próximos 7 dias"). Tocar no cabeçalho encolhe/expande e a escolha fica no
  aparelho (`planejamento_oq_fold`, `OQ_FOLD`). Na impressão os cabeçalhos somem.
- **Quadro de operações → seletor de Fazenda (v246)** — primeiro filtro do quadro (antes de Safra): *Todas as fazendas ·
  Fazenda Água Viva (n) · Fazenda Espora (n)*. A fazenda é deduzida do **prefixo do empreendimento** do talhão
  (`fazendaKey`: `FA-…` = Água Viva, `FE-…` = Espora; outro prefixo vira "Fazenda XX", sem prefixo = "Sem fazenda";
  nomes em `FAZENDAS`). Filtra as linhas do quadro e a lista do seletor Talhão; a escolha fica no aparelho
  (`planejamento_oq_faz`). O seletor só aparece quando há mais de uma fazenda.
- **Estoque → extrato do produto (v245)** — tocar no **nome do produto**, no número de **Entradas** ou no de **Saídas**
  abre o *Extrato* (`estExtratoOpen`): saídas conhecidas por **data · talhão · operação · origem (Operação / TS /
  Recomendação) · operador · quantidade** (fonte: `usoProdutosDe`, as mesmas do relatório de uso) e entradas por
  **data · fornecedor · nota · quantidade** (compras registradas, COMPRAS APP). O que a planilha tem além do que o
  aparelho conhece aparece como "lançado em outro aparelho ou direto na aba MOVIMENTAÇÃO ESTOQUE" (ou "ainda não
  enviado", quando é o contrário). Responde "de onde saiu esse 8,4?" sem abrir a planilha.
- **Estoque → zerar "Em pedido" e abater pela entrada (v244)** — digitar **0** (ou apagar) num produto que tem EM
  PEDIDO na planilha agora é uma edição de verdade (`pedido = 0` sobe para a planilha); antes o zero era tratado como
  "sem alteração" e o valor da planilha voltava. E toda **entrada registrada** (compra manual, NF-e confirmada,
  recebimento na fazenda) **abate** o em pedido do produto (`pedidoAbater`: 115 pedidos, chegaram 40 → 75; chegou
  mais que o pedido → 0), com aviso na tela; regravação de nota (reclassificar) não abate de novo.
- **Estoque → "Em pedido" ao lado de "Inicial" + aviso de recusa (v243)** — a coluna *Em pedido* saiu do grupo
  escondido da direita e virou a 3ª coluna (cabe na tela do celular sem rolar). No envio automático, se a planilha
  recusar uma edição (ex.: `produto não encontrado: …` quando o nome não está na aba PORTIFÓLIO, ou `sem permissão…`
  para usuário sem módulo Administrativo/Planejamento), o app agora mostra um aviso com o motivo (uma vez por motivo,
  `_pushFalhaAviso`) em vez de ficar mudo — o detalhe continua em Sincronizar → Log.
- **Mapa → ficha do talhão: cabeçalho (v241)** — o resumo passa a ter **Empreendimento** (nome completo, ex.: FA-SOJA
  IRRIGADO 26-27), **Cultura** (só a cultura, deduzida do empreendimento: `culturaNome` → Soja, Milho…), Variedade e
  **Stand** (última contagem da ação Stand do talhão — `standUltimo`: plantas/ha, plantas/m, % da meta e data; a linha
  só aparece quando existe contagem), depois Plantio, Estádio e Operações. v242: contagem anterior ao plantio real
  da safra atual fica de fora (é de outra safra ou teste) e a linha Stand abre `#/stand/<talhão>`.
- **Campo → área a aplicar: transpasse e aplicação parcial (v240)** — na 🚿 *Recomendação de aplicação* o campo
  **Área a aplicar (ha)** (`r.app.area`; vazio = área do talhão, `opAreaDe`) aceita área **maior** (transpasse: 100 ha →
  105) ou **menor** (parcial: 70). Calda, nº de tanques, totais, WhatsApp, recomendação/PDF e a baixa seguem essa área
  (mudar a área na tela Recomendação também leva para o Campo). O **Finalizar** ganhou **Área aplicada (ha)** com o
  aviso do que vai acontecer (`finAreaInfo`): maior ou igual ao talhão → **Concluída** (com a área registrada); menor →
  status **Parcial** (`r.areaFeita`, baixa só do que foi aplicado, já conta no estoque — `opBaixou`), com **▶ Aplicar o
  restante** (nova etapa com os ha que faltam; `r.etapas` guarda as anteriores e as baixas são **somadas**, mesmo id
  `op:` no razão) e **✔ Finalizar sem aplicar o resto** (ou a caixa *Encerrar assim mesmo* já no Finalizar). Parcial
  conta como "em andamento" nos filtros, no quadro e nas tarefas; a timeline mostra "Operação parcial (70 de 100 ha)";
  Reabrir limpa etapas, área e baixa. Tudo dentro do JSON da aba REALIZADO APP: sem mudança no `Code.gs`.
- **PDF da recomendação no Android (v239)** — o leitor de PDF do WhatsApp e de vários celulares Android **não abre
  links dentro do PDF** (só mostra a imagem), então o botão *ABRIR PARA DAR BAIXA* não funcionava lá. Agora o link
  de baixa também sai **fora** do PDF: a janela *PDF pronto* ganhou **🔗 Enviar o link de baixa (WhatsApp)**
  (`pdfLinkMsg`, mesma mensagem curta com o link), *Enviar o PDF* manda o link como texto junto do arquivo
  (`navigator.share` com `text`), e um aviso explica a limitação (em destaque no Android). No próprio PDF, o link
  curto entra também como **texto de verdade no rodapé** (`doc.textWithLink`, selecionável/copiável e clicável nos
  leitores que aceitam), e o bloco do botão avisa para abrir o PDF no Google Drive/Chrome se o botão não abrir.
- **NF-e → ➕ Novo produto (v238)** — ao lado do 🏛️ em cada item da conferência. Abre a folha *Novo produto*
  (`prodNovoOpen`) já preenchida com o nome do item, a unidade sugerida pela uCom da nota (`nfeUnApp`: L, KG, TON, SC)
  e o fornecedor; você ajusta nome, **classe** (lista das classes do portfólio + catálogo) e **unidade** e toca em
  *Cadastrar*. O produto entra no portfólio (lista de Preços + PROD, via `agProdutoGarantir` com `k:'novo'`) e o
  item fica **Confirmado** com o fator recalculado. Nome que já existe é reaproveitado, sem duplicar. Para
  fertilizantes, corretivos e outros itens que não estão no catálogo MAPA.
- **Celular: fonte ~20% menor em todos os módulos (v236 + v237)** — como já estava no quadro de operações. O bloco
  no fim de `styles.css` é gerado por `scripts/css_fonte_celular.py` (lê toda regra com `font-size` em px, aplica o
  fator `FATOR` = 0,81, arredonda em 0,5 px, mínimo 9,5 px; só `@media (max-width:640px)`). Ficam de fora: campos de texto (16 px — o iPhone
  não dá zoom ao tocar), o quadro de operações (já reduzido), PDF/impressão e os botões flutuantes. Mudou um tamanho
  de letra no CSS? Rode o script de novo — ele substitui o bloco.
- **Recomendação → cartões encolhidos e Finalizadas (v235)** — cada cartão nasce **encolhido** (cabeçalho + linha de
  resumo: nº de produtos, área, cultura, primeiros produtos); tocar no cabeçalho expande/encolhe (`recomToggle`,
  memória em `RECOM_UI.aberto`, sobrevive ao redesenho). **Rascunho** (em edição) e **Retorno recebido** (pede
  aprovação) ficam sempre abertos. As **aprovadas** saem da lista principal e ficam na seção **✅ Finalizadas (n)**
  recolhida no fim (abre sozinha no chip Aprovadas), ordenadas pela data da aplicação.
- **Recomendação → folha Buscar insumo (v233)** — no cartão em edição, o botão **🔍** da linha e o **🔍 Buscar
  insumo** do rodapé abrem a folha (`recomInsumoOpen`, modo `insumo` do `agPickOpen`): filtro por **categoria**
  (classes do portfólio + do catálogo), busca por nome / ingrediente ativo / fabricante, **📦 No app (portfólio)**
  primeiro (fabricante, unidade, preço, ingrediente ativo) e **🏛️ Catálogo MAPA** depois, filtrado pela cultura
  do talhão e sem repetir o que já existe no app. Escolher do catálogo cadastra o produto no portfólio + bula
  (`agProdutoGarantir`); a linha recebe produto, unidade, ingrediente ativo e carência da bula. Nome que não existe
  em lugar nenhum ganha a opção **➕ Cadastrar como novo insumo** (entra no portfólio sem classe/unidade). O
  **+ linha** continua para digitar à mão. Nada muda na planilha.
- **Recomendação → visão geral (v232)** — `#/recomendacao` abre **todos os talhões** (o seletor tem "Todos os
  talhões"; `#/recomendacao/<id>`, usado pelo mapa e pelo Campo, filtra um só). Contadores clicáveis **Total ·
  Pendentes · Atrasadas · Agendadas · Aprovadas** (`recomSit`: pendente = enviada/retorno recebido; atrasada = data
  passou sem aprovar; agendada = data de hoje em diante), **busca** que filtra os cartões sem redesenhar
  (`recomAplicaBusca`; talhão, operação, nome, alvo, cultura, produtos, status), atrasadas primeiro e aprovadas por
  último, estado vazio "Nenhuma recomendação encontrada". O painel "Nova recomendação" virou o botão flutuante
  **＋**, que abre as três opções em **pílulas** empilhadas acima dele e vira ✕ (v234; tocar fora recolhe) — os passos
  seguintes sobem numa folha (`recomNovaOpen`): **📅 A partir do planejamento** (talhão → operação; com talhão selecionado vai direto às
  operações), **📝 Recomendação direta** (em branco) e **🔁 Replicar recomendação** (`recomReplicar`: copia para os
  talhões marcados como rascunho, com nova data, área/cultura do destino e operação casada pelo nome). Cartão ganhou
  **Nome da aplicação** e **Tipo de aplicação** (`RECOM_TIPOS`: Terrestre, Drone, Avião, Pivô Central, Gotejo,
  Fertirrigação, Sulco de Plantio, Lanço, Incorporado), que saem no WhatsApp e no PDF. Nada muda na planilha.
- **🏛️ Catálogo MAPA no Administrativo (v231)** — na **conferência da NF-e**, em **Nova compra** e em
  **Receber sem XML**, o campo *Produto do app* ganhou o botão **🏛️** que abre a folha do catálogo (defensivos do
  AGROFIT e cultivares do SIGEF). Se o produto escolhido ainda não existe no app, ele é **criado no portfólio**
  (linha na lista de Preços da safra com classe, fabricante e unidade pela formulação) e, para defensivos, a
  **bula** é preenchida pelo catálogo (`agProdutoGarantir`, mesma rotina do 🏛️ da tela de Preços). Na NF-e a
  folha já abre buscando pelo nome do item; o item fica **Confirmado** com o fator recalculado para a unidade do
  produto. Item **Novo** (nada parecido no portfólio) recebe, depois que o catálogo carrega, a caixa *"🏛️ Catálogo
  MAPA sugere: marca · classe"* com **✓ Usar** — só quando a marca do catálogo está escrita no nome do item
  (`nfeSugereCatalogo`); itens Sugerido/Automático não ganham sugestão do catálogo. Nada muda na planilha nem no
  `Code.gs`: o produto novo sobe pelo mesmo caminho da lista de Preços.
- **Estoque (também no Administrativo)** — a mesma tela aparece nos módulos Planejamento e
  Administrativo (`VIEW_MOD.estoque='both'`, `TELA_MODS.estoque`); abrir por um módulo não troca de módulo.
  Operador com acesso ao Administrativo vê e edita o estoque inicial e o "em pedido".
- **Cotação** — itens a comprar agrupados por fornecedor, com exportação CSV.
- **Compras (entradas)** — compras registradas à mão, por XML de NF-e ou pelo
  Receber nota. A lista **sincroniza entre aparelhos** pela aba `COMPRAS APP` da
  planilha; excluir uma compra tira as entradas dela do estoque em todos os aparelhos.
- **Sincronizar → Log detalhado** — cada conversa do app com a planilha (compras, baixas, de-para,
  execução, edições, puxar, NF-e…): hora, quanto demorou e o que a planilha respondeu (erros em vermelho,
  lentos > 20 s em amarelo). Filtro "Só problemas" e botão **Copiar** para mandar o log numa mensagem.
  Guarda as últimas 300 no aparelho.
- **Login** — tela **Entrar** (login + PIN), **Minha conta** (trocar PIN, sair) e, para o administrador,
  **👥 Usuários**: criar/editar pessoas, perfil (Administrador/Operador), módulos e telas liberados
  (nenhuma tela marcada = todas do módulo), redefinir PIN, desativar. O menu, o Início e as rotas só
  mostram o que é liberado; quem filtra os dados de verdade é a planilha (ver `sync/README.md`).
- **Modo embutido** (`?embed=receber`) — o app aparece dentro de outro (módulo **📦 Receber insumos** do
  Pesagem v2, mesmo site `favbalanca-ai.github.io` → mesmo login no aparelho): sem menus, só as abas
  **Receber** e **Pendências** (conforme a permissão), além de Entrar / Minha conta / ⚙️ Sincronizar.
  Não troca o módulo salvo do app normal.
- **Mapa → 🏷️ Mostrar/Ocultar nomes** — botão no topo do mapa que liga/desliga o nome dos talhões sobre os
  contornos (sem redesenhar o mapa: mantém o zoom). A escolha fica guardada no aparelho.
- **Celular → menu ⋯ Mais (v219)** — no módulo Campo o menu de baixo fica com **Painel · Mapa · Campo ·
  Timeline · ⋯ Mais**; Monitoramento, Chuva, Stand, Aferição, Recomendação, Misturas, Relatórios e Sincronizar
  abrem pela folha **Mais** (`navMaisOpen`; itens marcados com `data-mais="campo"` no `index.html` e
  `data-fold` pelo `applyModule`). Só mostra as telas liberadas pelo login; a tela atual fica destacada e o
  botão Mais fica ativo quando ela está dentro dele. No computador a lista lateral continua completa.
- **Mapa → 📍 Seguir, botão ＋ e 🛰️ NDVI (v225)** — *Seguir* liga/desliga o acompanhamento do GPS
  (`geoSeguir`, `watchPosition`): ponto azul com círculo de precisão, mapa centrado e seguindo; o status mostra
  ±m e o talhão em que você está (`talhaoNaPosicao`, ponto-no-polígono). Lembrado no aparelho
  (`planejamento_mapa_seguir`) e funciona **sem internet** (limites e ponto são desenhados localmente; só o fundo de
  satélite precisa de rede — o status avisa). O **＋** flutuante (`mapaFab`) abre o Nova Ação do talhão onde você
  está; fora dos limites ou sem GPS, abre a lista de talhões (mais próximos primeiro). **NDVI**: camada WMS do
  **Copernicus Data Space** (Sentinel-2, 10 m) com o ID da configuração que a dona cola em *⚙️ Configurar NDVI*
  (guardado só no aparelho, `planejamento_cdse`; é o mesmo Instance ID do Monitor de Irrigação, camada padrão `VEGETATION_INDEX`). **v227:** se a planilha tiver a aba **CONFIG APP** com `COPERNICUS INSTANCE ID`, o puxar traz `config_app` e o app usa esse ID em todos os aparelhos (`ndviPlanilha`); o ID colado no aparelho continua vencendo; controles de data final, janela (7–90 dias) e nuvem máxima;
  o serviço devolve a imagem mais recente da janela (`PRIORITY=mostRecent`); legenda no mapa; erro de tile avisa
  uma vez. **Talhão em foco (v228)**: escolhendo um talhão com limite, o app pede ao FIS do Sentinel Hub as
  datas das passagens pelo **WFS** da configuração (`ndviDatas`, 90 dias até a data, nuvem ≤ 60 %, DSS10 = L2A com
  reserva DSS2) e, para a passagem escolhida, pede o **NDVI cru** (`ndviStats`: GetMap em CRS:84 com evalscript
  que grava o valor no vermelho e a máscara no alfa, ~10 m por pixel até 512 px, `GEOMETRY` do limite), lê os pixels
  numa canvas e calcula mín/máx/média e o 5º e 95º percentil no aparelho (o FIS do Sentinel Hub não existe no
  Copernicus Data Space — responde 404). Depois desenha a camada **recortada no limite** com um evalscript
  de **6 faixas** entre esses percentis (`ndviEvalFaixas`, cores RdYlBu, vermelho = baixo, azul = alto). A legenda
  mostra os 6 intervalos, a média e a variação; seletor de passagem (mais nova primeiro); mapa enquadra o talhão;
  com o NDVI ligado os limites ficam só no contorno tracejado. A ficha do talhão passou a abrir com as seções **encolhidas**.
- **Mapa → Ficha do talhão (v218)** — tocar no limite do talhão abre um cartão (`talFichaOpen`) com nome,
  área do limite e do cadastro, **resumo** (cultura, variedade, plantio + DAP, estádio, status das operações)
  e as operações das duas safras agrupadas por tipo (`talFichaTipo`): **Semeadura**, **Adubação**,
  **Correção de solo** e **Pulverizações** — realizada com a data real e as doses realizadas, planejada em cinza,
  atrasada em vermelho, cancelada riscada — mais as últimas **ocorrências e aferições**. Botões ➕ Nova Ação,
  📋 Campo e 🔍 Centralizar; tocar fora fecha.
- **Nova Ação** — botão da ficha do talhão no mapa (ou ➕ *Ação* na lista de limites / ➕ *Nova ação* na tela
  do talhão no Campo) abre a folha **Nova Ação**: Ocorrência e Outras ocorrências → Monitoramento;
  Recomendação; **Aferição**; Aplicação → operações do talhão; Stand; Anotação e Estimativa de
  produtividade aparecem como *em breve*. Embaixo, links para Operações e Timeline.
- **Campo → Aferição** (`#/afericao/<tipo>~<talhão>`, menu *Aferir*) — abas **Dados** e **Histórico**
  (histórico filtrado pela máquina escolhida). O resumo é recalculado enquanto digita:
  - **Aplicação (pulverizador):** comprimento, largura da barra, espaçamento entre bicos, volume (mL) de
    cada bico no tempo do percurso → **L/ha = média × 10 ÷ (comprimento × espaçamento)**, total na barra,
    CV entre bicos, bicos fora de ±10%, diferença da vazão alvo.
  - **Colheita (perda):** comprimento × largura (m²), peso (g) ou nº de grãos × PMS → **kg/ha = g ÷ m² × 10**
    e sc/ha.
  - **Semeadura: adubo:** g por linha → kg/m e **kg/ha = média × 10 ÷ (comprimento × espaçamento)**; alvo
    sugerido pelo adubo da operação de plantio.
  - **Semeadura: sementes:** contagem (ou peso + PMS) por linha → sementes/m e **sementes/ha**; alvo
    sugerido pela população do plantio.
  - Velocidade: digitada ou calculada pelo **tempo do percurso** (comprimento ÷ tempo × 3,6).
  - Salva na planilha (aba **AFERICOES APP**, ver `sync/README.md`); depois de salvar, a próxima aferição
    já vem com a mesma máquina e medidas. Excluir marca como excluída (some em todos os aparelhos).
- **Campo → Anotações e ocorrências** (`#/ocorrencia/<tipo>~<talhão>`) — pelo menu Nova Ação: **Anotação** e
  **Outras ocorrências → Climáticas / Manutenção/Melhorias / Solo/Fertilidade**. Todas com **Tirar foto /
  Selecionar imagem** (reduzida no aparelho e enviada ao Drive; sem sinal, fica na fila e sobe depois),
  atividade e **Compartilhar** (abre o compartilhar do celular com o texto e a foto; sem suporte, WhatsApp).
  Climática: evento, situação, estádio (lista dos estádios da cultura) e período. Manutenção: ação e **Gerar
  tarefa** (cria a tarefa no quadro do módulo Tarefas). Solo: situação e ação. Aparecem na **Timeline** e
  vão para a planilha (aba **OCORRENCIAS APP**). A "Ocorrência" (pragas/doenças) continua no Monitoramento.
- **Campo → Estimativa de produtividade** (`#/produtividade/<talhão>`, pelo menu Nova Ação) — atividade, **PMS**,
  **fator de correção** (padrão 20%), estádio e tipo de amostragem (**Planta**: nós improdutivos, nós, vagens,
  grãos · **Espiga**: fileiras × grãos por fileira). Quadro Informações: talhão, cultura, cultivar (semente do
  plantio), **amostras recomendadas** (1 a cada 5 ha), plantas **estabelecidas** (da última contagem de Stand,
  pode corrigir) e **produtivas** (estabelecidas × (1 − fator)), média de grãos por planta, **sc/ha** e a
  comparação com a produtividade planejada. Botão **+** abre o **teclado grande**: digite o número e toque no
  que ele é; **OK** guarda a planta e já abre a próxima, mostrando o sc/ha da planta.
  **sc/ha = produtivas × grãos/planta × PMS ÷ 1.000.000 ÷ 60.** Vai para a planilha (aba **PRODUTIVIDADE APP**)
  e aparece na Timeline.
- **Campo → Contagem de Stand** (modelo novo) — atividade, comprimento, espaçamento e meta (sugerida pela
  população do plantio); uma linha por fileira contada. Quadro **Informações**: linhas, **densidade**
  (média ÷ comprimento ÷ espaçamento × 10.000), **CV entre linhas**, plantas/metro, % da meta.
  - **Informar distâncias** (chave): cada linha ganha dominadas, duplas, ausentes e o botão 📏 — a tela
    **Posição das Plantas (cm)** recebe a medida na trena de cada planta (a 1ª no 0). Com a trena o app
    conta sozinho plantas, duplas (< 0,5× o espaçamento ideal) e ausentes (> 1,5×; conta as que faltaram no
    vão). Espaçamento ideal = 100 ÷ plantas/m da meta (sem meta: a média medida). Mostra **CV de
    distribuição**, **% inconformes**, % dominadas/duplas/ausentes.
  - Sincroniza com a planilha (aba **STAND APP**); excluir marca como excluída. Contagens antigas continuam
    aparecendo (e sobem para a planilha).
- **Campo → Quadro de operações** — ao abrir *Operação de Campo* sem escolher talhão aparece o quadro:
  uma **linha por talhão** (nome, cultura · cultivar, área, *Detalhes ›*) e um **cartão por operação**
  (nome, atividade, data, **DAA** = dias desde a aplicação, **Pos. Ciclo** = dias depois do plantio).
  Cores: verde = aplicado · listrado = em andamento · amarelo = faltam até 3 dias · vermelho = atrasado ·
  cinza = dentro do prazo · riscado = *não será realizada*. Filtros de safra (1ª, 2ª, ambas), atividade
  (pela classe dos produtos: Herbicida, Fungicida, Plantio…) e talhão; botão 🖨 Imprimir. O **+** do cartão
  abre o talhão já com a operação aberta. No celular a coluna do talhão fica fixa e os cartões rolam de lado;
  a fonte é menor (v221: cartões de 96 px e 9,5 px, legenda e linha do tempo compactas) para caber mais na tela.
  - **Tocar no cartão** abre uma janelinha: data estimada, data efetiva (em vermelho com ⚠ e quantos dias
    antes/depois, se diferente da estimada), dias após aplicado, situação e a tabela **Produto · Dose/ha ·
    Total** no talhão (dose realizada quando informada, senão a do plano; extras incluídos) + *Ver aplicação ›*.
    No celular ela aparece presa embaixo; fecha no ✕, tocando fora ou com Esc.
  - **Ver planejamento ›** (na janelinha; só para quem tem o Planejamento): abre o talhão no Planejamento, já
    na operação (aberta e destacada em vermelho por alguns segundos) — insumos, doses, DAE e máquina.
  - **‹ Recuar / Avançar ›** (na janelinha): troca a operação de lugar com a anterior/próxima da mesma safra
    do talhão. É só a **ordem de exibição** (quadro e tela do talhão) — vale mesmo com operações concluídas,
    não reescreve a aba do talhão nem mexe em baixas. Fica no registro da operação (`ord`) e sobe para a
    planilha junto com a execução do Campo (aba REALIZADO APP), então aparece igual nos outros aparelhos.
    Sem `ord`, vale a ordem do planejamento.
  - **Visualizar: Por data (semanas)** (padrão) — as colunas são **semanas, iguais para todos os talhões**: cada
    cartão cai na coluna da semana da sua data (mesma semana no mesmo talhão = cartões empilhados); semanas sem
    operação viram colunas estreitas (o mês aparece na virada); coluna "Sem data" no fim para quem não tem
    plantio. A **linha vermelha de HOJE é reta** de cima a baixo, no dia certo dentro da semana, com a etiqueta
    HOJE no cabeçalho; o quadro abre rolado com a semana de hoje no meio. O cabeçalho da semana (*Mais detalhes*)
    lista as operações daquela semana. **Por operação** mantém o quadro antigo (colunas = ordem das operações).
    A escolha fica guardada no aparelho.
  - **Linha do tempo** acima do quadro: régua com os meses, um traço colorido por operação (cor da situação),
    parte já passada listrada, os próximos 7 dias em amarelo e a marca vermelha **Hoje dd/mm**; ao lado, quantas
    estão atrasadas e quantas vencem nos próximos 7 dias. Em cada talhão, uma **linha vermelha** no vão entre os
    cartões mostra onde fica o hoje (depois da última operação com data até hoje); a linha ocupa a altura toda e
    emenda com a do talhão de baixo, formando uma linha vertical contínua onde os talhões estão no mesmo ponto, e o
    cabeçalho "Mais detalhes" ganha a etiqueta **HOJE** no vão da maioria dos talhões. Sai também na impressão.
  - **⚠** no cartão = aplicada em data diferente da estimada · **🔔** = retorno do operador esperando aprovação.
  - **Mais detalhes** (acima de cada coluna): a mesma operação em todos os talhões do quadro — situação,
    estimada, efetiva, DAA e produtos (dose/ha · total), com **+** para abrir cada uma.
- **Status "Não será realizada"** — 4º botão no registro da operação (além de Pendente / Em andamento /
  Concluída). Não conta como atrasada nem como próxima, sai da % de conclusão e tem o chip *Não realizadas*;
  "↩ Voltar a pendente" desfaz.
- **Campo → tirar/voltar produto planejado da aplicação** — na tabela Insumo · Planejado · Realizado da
  operação, o **✕** tira o produto *desta aplicação* (linha riscada, "fora desta aplicação", **↩** volta). Só a
  execução muda (`r.excl[iid]`, vai com a execução para a planilha): o **planejamento do talhão fica igual**.
  Calda por tanque, WhatsApp, recomendação/PDF, baixa no estoque, TS/plantio e o quadro ignoram o produto
  tirado. **+ insumo extra** inclui um produto; os extras passam a entrar também na recomendação/PDF, e a
  recomendação de uma aplicação (não plantio) é refeita a partir do Campo a cada envio, enquanto o operador
  não respondeu. Operação concluída não mostra o ✕.
- **Campo → Recomendação de TS** — toda operação com **semente + produtos de TS** ganha a seção
  🧪 *Recomendação de TS* e o botão **Enviar TS**. A batelada é medida em **bag** (a unidade da semente
  no planejamento, ex.: 5MM); as doses vêm do **planejamento** (por ha) e viram "por batelada"
  (`dose/ha ÷ bags/ha × bags por batelada`). Mostra nº de bateladas, a última (parcial), sementes/ha e,
  com o PMS (opcional), kg/ha. O operador abre o link (`retorno.html` em modo TS), vê a dose por batelada
  e dá baixa: a **semente e os produtos de TS saem do estoque** nessa hora e a operação de plantio
  continua aberta — ao concluir o plantio eles **não saem de novo** (`opBaixaEff`). Se o TS voltar
  **depois** do plantio concluído, a baixa do plantio é reenviada sem a semente; reabrir/reprovar/excluir o
  TS faz o contrário (`tsMarca`). O custo realizado do talhão soma a baixa do TS. Unidades em branco no
  PORTIFÓLIO aparecem como aviso (preencher na planilha).
- **Campo → operação SÓ de TS** — operação **sem semente** mas com produto de classe TS (ex.: "Tratamento
  de sementes" planejado como operação própria) usa o **modelo de batelada**, não o de pulverizador: a
  semente é **emprestada da operação de plantio** da mesma safra (`tsSemDe`), **todos** os produtos da
  operação (TS, fungicida, biológico…) viram dose por batelada e o botão principal é **📲 Enviar TS ao
  operador** (a seção 🚿 de aplicação some). Enviar deixa a operação *em andamento*; a baixa do operador
  (só os produtos — a semente **não** entra, ela baixa no plantio) **conclui a operação** com a data de
  hoje, sem segunda baixa (`tsCalc().soTS`, `tsRecomFromOp` → `tsCfg.semInfo`, `tsMarca`, `opBaixaEff`).
  O link do operador leva a semente em `ts.sn/sd/so` para calcular a batelada.
- **Campo → Recomendação de plantio** — na operação com semente, a seção 🚿 de aplicação vira
  🌱 *Recomendação de plantio*: **população (sementes/ha)** — já vem a do planejamento (bags/ha × sementes
  por bag) e pode ser informada —, plantadeira, início e fim. **Linhas sempre a 50 cm** (fixo):
  `sementes por metro = população × 0,5 ÷ 10.000` (200.000/ha → 10 por metro). Fertilizantes e líquidos
  só **por ha** (kg/ha ou L/ha; tonelada aparece em kg), sem conta de tanque. O WhatsApp e o
  `retorno.html` (modo plantio) mostram "200.000 sementes por ha · 10 por metro" e as doses por ha; na
  baixa, o adubo é digitado em kg e volta para a planilha na unidade do estoque (t). Ao concluir, o
  plantio vira realizado (dia 0 do DAE). Mostra se o TS já foi feito; depois de enviar o TS, os
  produtos de TS saem da recomendação de plantio.
- **Campo → PDF da recomendação** — ao lado de cada "Enviar por WhatsApp" (TS, plantio e aplicação) há
  **🖨 PDF (com link de baixa)**: gera a recomendação pronta para imprimir/salvar ("Salvar como PDF") com o
  botão **👉 ABRIR PARA DAR BAIXA** clicável no PDF (o mesmo link do WhatsApp para o `retorno.html`).
  Gerar o PDF conta como enviado (TS "enviado"; operação "em andamento"). O PDF de plantio mostra em
  destaque sementes por ha, sementes por metro (linhas a 50 cm) e as doses por ha; o de TS, a dose por
  batelada. A tela Recomendação (🖨) usa o mesmo PDF. O link do PDF é **curto** (`retorno.html?s=…&r=<id>`)
  e vem com **QR Code**: ao gerar, o app grava a recomendação na aba `RECOM LINKS` (`__recomLink`) e a
  página do operador busca o resto em `?acao=recom&id=`. Sem o Code.gs novo (ou sem conexão), o PDF sai
  com o link longo, sem QR. QR via `qrcode-generator@1.4.4` (jsDelivr, carregado só ao gerar o PDF).
  O **arquivo PDF é montado no próprio app** (`pdfArquivo`: `html2canvas@1.4.1` + `jspdf@2.5.1`, jsDelivr):
  "Imprimir → Salvar como PDF" do celular perdia os links. A página vira imagem (mesmo visual da
  impressão, ~200–300 KB) e o link entra como link de verdade sobre o botão e o QR Code. O PDF sai
  **sempre numa página só**: se passa do A4, encolhe para caber (até 62%); se for muito comprido, a
  página cresce na altura (nada de tabela/QR cortados entre páginas). Abre a janela
  **PDF pronto**: 📲 Enviar o PDF (WhatsApp… — compartilhar do celular), ⬇️ Baixar, 👁 Abrir e 🖨 Imprimir.
  Sem internet para o gerador, cai na impressão como antes.
- **Máquinas** — catálogo de conjuntos (custo de operação) com **R$/HM** e
  **preço do diesel** editáveis; calcula custo de máquina/ha, diesel/ha e custo
  total/ha, além do custo médio por passada.
- **DRE Orçada** — resultado por cultura: Receita = Produção × Preço; Custo =
  insumos + **máquinas** (somadas por operação) + **arrendamento/outros**
  (R$/ha editável). Preço de venda, custo de máquinas e arrendamento editáveis.
- **Relatórios → Uso de produtos por talhão** (módulo Campo) — só o que **já saiu do estoque**
  (baixas aprovadas): operação concluída com baixa (`opBaixaEff`, sem contar em dobro o que o TS
  já tirou), TS feito (`r.ts.baixa`: semente + produtos) e recomendação avulsa aprovada. Seletor
  de talhão: um talhão mostra **totais por produto** (quantidade, valor = qtd × preço da planilha)
  e os **lançamentos** (data, operação, produto, quantidade, quem); "Todos os talhões" mostra a
  tabela por talhão (R$ e R$/ha, clique abre o talhão) e os totais da fazenda por produto.
  Botões ⬇ CSV e 🖨 PDF (um bloco por talhão). Funções: `usoProdutosDe`, `usoTotais`,
  `usoProdutosHtml`, `exportUsoProdutosCsv`, `exportUsoProdutosPDF`.
- **Preços → 📘 Bula do produto** — botão em cada produto do portfólio abre a ficha: ingrediente ativo,
  concentração, pH ideal da calda, dose mín/máx da bula, carência (dias), reentrada (horas), classe
  toxicológica, grupo/modo de ação, links da bula e da FISPQ, observações, e **anexar PDF** (bula e FISPQ
  vão para a pasta "Bulas" do Drive; o link volta para a ficha). Grava na aba **BULAS APP** (`__bula`,
  `__bulaArquivo`; `bulaDe`, `bulaSalvar`, `bulaArqEnviar`, `bulaApplyPulled`). A **recomendação** usa a
  ficha: ingrediente ativo e carência dos itens (`recomNorm`), reentrada sugerida = a maior entre os
  produtos (`recomCreate`), aviso **⚠ fora da bula** quando a dose sai da faixa (`bulaDoseAviso`) e o pH
  ideal da calda no cartão e no PDF (`bulaPhTxt`). Sem bula, vale a coluna ATIVOS da planilha, como antes.
- **Campo → dose por tanque ajustável** — na 🚿 Recomendação de aplicação, a coluna **Por tanque** dos líquidos
  é editável: digitar o volume redondo que vai no tanque (ex.: 27,5 em vez de 27,503) recalcula a **dose/ha
  realizada** (volume ÷ ha por tanque), a caixa "Realizado" da tabela de insumos, o total na área, o WhatsApp,
  o PDF e a página do operador (`recomItensFromOp` usa a dose ajustada). Abaixo do produto aparece a dose e a
  diferença % vs o planejado. Botão **⚖ Arredondar por tanque** arredonda todos (0,5 L acima de 10 L · 0,1 L
  entre 1 e 10 · 0,01 L abaixo de 1). Digitar o volume exato do planejado limpa o ajuste. O planejamento do
  talhão não muda (`tankSetDose`, `tankArredondar`, `tankRefresh`).
- **Arredondar pela embalagem** — a ficha 📘 Bula ganhou **Embalagem (tamanho + unidade)** (ex.: 5 L, 15 kg;
  coluna EMBALAGEM na aba BULAS APP). Com embalagem cadastrada, ⚖ Arredondar leva o volume por tanque para a
  **meia embalagem mais próxima** (19,5 L c/ 5 L → 20 L; 31 kg c/ 15 kg → 30 kg; 17 L → 17,5 L); sem embalagem,
  vale o passo 0,5/0,1/0,01 (`embDe`, `embTxt`, `tankRedondo`). Ao lado do volume aparece "📦 4 emb. de 5 L" — no
  quadro, no WhatsApp, no PDF e na página do operador (`it.e`/`it.eu` no link). **Sólidos de calda** (WG/WP em
  kg/g: herbicida, inseticida, fungicida…) agora entram na seção "Na calda (tanque)" com coluna por tanque;
  fertilizante, corretivo e semente continuam em "Sólidos — distribuição" (`vaiNoTanque`).
- **TS: bateladas e quantidade por batelada ajustáveis** — na 🧪 Recomendação de TS, a caixa **Nº de
  bateladas** recalcula a batelada (semente total ÷ nº) para ficarem todas iguais, sem última parcial; a coluna
  **Por batelada** é editável por produto (a dose/ha realizada = qtd ÷ bags por batelada × bags/ha da semente;
  `tsCalc` usa a dose ajustada) e **⚖ Arredondar por batelada / embalagem** usa a mesma regra do tanque
  (`tsArredondar`, `tankRedondo`). "📦 N emb." aparece no quadro, no WhatsApp, no PDF e na página do operador.
- **Campo → quadro no PC** — com o quadro aberto o conteúdo deixa de ter largura máxima
  (`.content:has(.oq-wrap)`), e no modo *Por data (semanas)* a semana com **3+ cartões** num talhão vira
  coluna **dupla** e com **6+** vira **tripla** (`oq-cell-2`/`oq-cell-3`, cabeçalho com a mesma largura);
  no celular continua uma coluna simples.
- **🏛️ Catálogo MAPA (Agrofit)** (`#/catalogo`, v222; menu do módulo Preços e ⋯ Mais do Campo) — todos os
  **defensivos registrados no Ministério da Agricultura** (4.4 mil produtos): chips por classe com contagem,
  busca por marca / ingrediente ativo / registro / fabricante e filtro por cultura (produtos "todas as culturas"
  entram em qualquer filtro). A ficha mostra tipo, nome comercial, princípio ativo com concentração, fabricante,
  registro MAPA, formulação, classes toxicológica e ambiental, modo de ação, categoria, uso em orgânicos,
  culturas registradas e, para as culturas da fazenda, os **alvos registrados** (nome comum + científico).
  Os dados são `app/agrofit/produtos.json` (1,7 MB) e `pragas_<cultura>.json` (50–150 KB cada), gerados pela
  ação do GitHub **Catálogo MAPA (Agrofit)** (`scripts/agrofit_build.py`, culturas em
  `scripts/agrofit_culturas.txt`) todo dia 1 ou por *Run workflow*; o app baixa ao abrir a tela e guarda no
  IndexedDB (`agrofitCarregar`), então funciona sem internet depois da primeira vez. Nada vai para a planilha.
  - **Abas (v223)**: **🧪 Insumos** (acima) · **🐛 Alvos** · **🌱 Cultivares**. *Alvos* lista os ~1.700 alvos do
    AGROFIT (`agrofit/alvos.json`): chips por tipo (praga, doença, planta daninha, nematoide — deduzido da classe dos
    produtos registrados), busca por nome popular/científico, filtro por cultura; a ficha traz culturas com registro
    e, nas culturas da fazenda, os **produtos registrados para o alvo** (abrem a ficha do insumo). *Cultivares*
    (`agrofit/cultivares.json`, `scripts/sigef_build.py`) vem do **SIGEF** (dados abertos: campos de produção de
    sementes inscritos no MAPA): 12,7 mil cultivares de 335 espécies, com espécie (nome comum + científico),
    categorias de semente, campos por estado, safras e área inscrita; filtro por espécie e busca. O nº RNC não está
    nos dados abertos — a ficha tem o botão *RNC no CultivarWeb* (site do Ministério, com código de imagem).
  - **Catálogo nos cadastros (v224)** — folha de busca (`agPickOpen`, mesmo padrão do Nova Ação) filtrada pela
    cultura do talhão: **Preços → 🏛️ na linha do produto** (Defensivos: preenche marca, classe do app
    (`agClasseApp`), fabricante curto e unidade pela formulação (`agUnDe`: SL/EC/SC… = L, WG/WP/SP… = KG) e cria a
    **ficha da bula** com ingrediente ativo, concentração, classe tox., grupo, formulação e registro; Sementes:
    cultivar do SIGEF vira produto SEMENTE em SC); **Monitoramento → 🏛️ ao lado de Alvo** (alvos registrados para
    a cultura; preenche o alvo e marca a categoria praga/doença/daninha); **Recomendação → 🏛️ em Alvo e em
    Cultivar** (cultivares da espécie do talhão). O que for digitado à mão continua valendo.
  - **Bula → 🏛️ Buscar no catálogo MAPA**: procura o produto pelo nome (ou pelo registro já preenchido), lista
    os candidatos e, ao escolher, preenche **ingrediente ativo, concentração, classe tox., grupo/modo de ação,
    formulação e registro MAPA** (campos novos `form` e `reg`); você confere e salva.
- **Bula → 🔎 Buscar na web e ⬇ Baixar e anexar pelo link** — embaixo de "Link da bula" e "Link da FISPQ".
  Buscar abre o Google com a pesquisa pronta (`"PRODUTO" bula pdf` / `FISPQ pdf`); a dona copia o endereço do PDF
  para o campo e toca em Baixar: o app manda `__bulaBaixar:{url,tipo}` e a **planilha** baixa o arquivo (o navegador
  do app não consegue, por CORS), guarda na pasta "Bulas" do Drive e devolve o link, que entra na ficha com o
  nome do arquivo e o link de origem (`bulaBuscar`, `bulaBaixar`). Link que não é PDF, 404 ou > 15 MB: aviso e o
  campo fica como estava.
- **Campo → Misturas** (`#/misturas`) — banco de misturas de produtos com eficácia. Toda **recomendação de
  aplicação aprovada** (retorno do operador aprovado) vira um registro automático (`misturaDeRecom`): produtos
  e doses, alvo, talhão, cultura, estádio, data, calda, condições, máquina e operador; TS e plantio não entram;
  reprovar/reabrir a recomendação tira a mistura se ainda não foi avaliada. A **avaliação** (⭐ botão no cartão da
  operação concluída no Campo e na tela Misturas) tem nota Eficaz / Parcial / Não eficaz, data (dias após a
  aplicação calculados), observação e fotos (Drive). A tela agrupa combinações iguais (mesmos produtos, mesmo
  com doses diferentes) com nº de aplicações, barra ✅➖❌⏳ e a lista de aplicações; painel "A avaliar" e filtro
  por nota. A Timeline mostra "eficácia: …" no evento da aplicação. Aba **MISTURAS APP** (`__mistura`;
  `mistApplyPulled`, `mistAvalSalvar`, `mistFotosEnviar`).

## Baixa do operador e aprovação (v180)

- A baixa que o operador envia pelo link (aplicação, plantio e TS) chega como **Retorno recebido** e só sai
  do estoque quando o administrador **aprova** — no cartão da operação no **Campo** (✅ Aprovar baixa /
  ✖ Reprovar) ou na tela Recomendação. Vale só o **último envio** do operador e só uma vez
  (`retornoTs`): reprovar/reabrir não "volta sozinho" no próximo puxar.
- Uma baixa só é marcada como enviada se a planilha **aceitou** (`postOk`); planilha ocupada = tenta de novo.
  A página do operador só mostra "Baixa enviada!" com o OK da planilha.
- Números digitados: `numBR` — "2,5" e "2.5" = 2,5; "1.500" = 1500.
- Operação concluída / TS feito: PDF e WhatsApp não criam outro link de baixa (o PDF diz "Baixa já registrada").

## Revisão fase 1 — nada se perde entre aparelhos (v216)
- **Tarefas e Equipe com merge por registro.** Cada tarefa/integrante leva `_u` (hora da última mudança) e as
  exclusões viram lápides (`TAREFAS.excl` / `EQUIPE.excl` = `{id:_u}`). O envio vai com `merge:1` e a planilha
  mescla por id (abas EQUIPE APP / TAREFAS APP ganham colunas ATUALIZADO e DEL). `tarefasApplyPulled` mescla
  registro a registro (`tarefasMerge`): o celular B não apaga mais a tarefa que A criou, e uma tarefa criada sem
  internet não some ao reabrir.
- **Marcas de envio guardadas no aparelho.** As assinaturas de cada conjunto viram um hash curto (`sigHash`) e
  ficam em `planejamento_sync_sigs` (`sigsSalvar`/`sigsCarregar`). Ao reabrir, o que foi feito offline continua
  pendente e sobe no portão de entrada — antes, a primeira puxada carimbava tudo como enviado.
- **Fotos e PDFs pendentes no IndexedDB** (`idbGet`/`idbSet`, `filaCarregar`/`filaSalvar`), fora do limite de 5 MB
  do localStorage; o que estava no localStorage migra sozinho. PDF pelo celular limitado a 2 MB (acima disso,
  "Baixar e anexar pelo link"). `lsSet` avisa uma vez por minuto quando a memória do aparelho enche.
- **Baixas de estoque na fila.** `pushOpSaida`/`clearOpSaida` esperam a sincronização ficar livre
  (`esperaLivre`); limpeza de saída que falhou fica marcada (`saidaClearPend`) e `pushSaidasPendentes` reenvia.
- **Hora da planilha nos carimbos.** O puxar traz `_srv.now`; `srvRelogio` calcula o desvio do relógio do celular
  e `tsAgora()` é usado em todo `_u` (um celular com hora errada não vence nem perde o conflito à toa). Desvio
  acima de 2 min aparece no Log detalhado.
- Tipo cuja aba a planilha ainda não confirmou fica pendente no lote (não é descartado); `limitesApplyPulled`
  igual aos demais mapas; `realEnsure` nasce com `_u`; funções de envio antigas (`ocorPush`, `realizadoPush`…)
  removidas; `SYNC_TIPO` completo.

## Revisão fase 3 — app no celular (v217)
- **Memória por render (`memo`).** Dentro de `route()` as funções pesadas — `effItems`, `opsOf`,
  `campoOpsDoTalhao`, `talhoesAll`, `plantioRealAutoDe`, `opDataPlan`, `oqAtividades` — calculam uma vez por
  chave e reaproveitam o resultado no mesmo desenho da tela (`_M`). A memória nasce no começo de cada `route()`
  e é zerada no fim, então nunca fica velha: a próxima tela já vê a mudança. Fora do render (eventos) calculam
  normalmente.
- **`mergePrecosProdutos` só refaz quando a lista de preços muda** (`PRECOS_VER`/`_mpKey`): `savePrecos`,
  a chegada de preços da planilha e a troca da lista de produtos invalidam o atalho.
- **`pendingInfo` com folga de 400 ms** (`_piCache`): o contador de pendências, chamado várias vezes por
  gravação, não refaz a conta em sequência.
- **Envio delta (`loteDelta`).** Como a planilha mescla por chave/`_u`, cada tipo manda só os registros que
  mudaram desde o último envio OK (`LOTE.ult`, com 1 min de folga, guardado em `planejamento_sync_sigs.__ult`).
  Sem marca anterior, ou a cada 20 envios, vai o conjunto inteiro (rede de segurança). Vale para os mapas
  (operações, ocorrências, misturas, bulas…) e para as listas de tarefas/equipe.
- **`numBR` em todos os campos numéricos** (`numBRn` devolve `null` quando o campo foi apagado): "1.500" vira
  1500 e "2,5" vira 2,5 também na dose realizada, vazão/tanque, resultados, novo talhão, adicionar em massa e
  ajuste de vazão.
- Todo carimbo `_u` usa `tsAgora()`; código morto removido (`doseDe`, `fieldSig`, `parsePontos`, `_pctParse`,
  `custoClasseHa`).

## Sincronização mais rápida (v211)
- **Envio em lote.** Os registros do Campo (execução, ocorrências + fotos, misturas, bulas, stand, aferições,
  produtividade, limites, resultados, tarefas) não têm mais um temporizador e um pedido cada: `scheduleXxxPush`
  só marca o tipo (`loteAgendar`) e, 1,5 s depois da última mudança, `loteEnviar` manda tudo o que mudou numa
  requisição `__lote` (fotos/PDFs sobem antes, para virarem link). Tabela `LOTE_TIPOS` (payload, assinatura,
  rótulo). Com Code.gs antigo (sem `cap.lote` no puxar) manda um pedido por tipo, como antes. Ao entrar/sair do
  app, `loteEnviarTudo()`.
- **Planilha relê só o que mudou.** O Code.gs guarda uma chave de cache por aba: depois de gravar uma mistura, o
  próximo puxar relê só MISTURAS APP (antes: as 17 abas). O Log detalhado mostra quais abas foram relidas.
- **Checagem leve de verdade.** O "mudou alguma coisa?" (a cada 45 s) responde do cache; se o cache está frio,
  responde "frio" na hora e o app puxa direto (uma leitura em vez de duas).

## Desempenho (v181)

- **Redesenho parcial** (`morphInto`): na MESMA tela (edição, sincronização) o app compara a tela nova
  com a atual e troca só o que mudou — o campo em que a pessoa está não é tocado (não perde o foco).
  Vale para Estoque, Talhão, Talhões, Campo, Demanda, Cotação, Painel, DRE, Resultados, Máquinas,
  Empreendimentos, Recomendação, Preços, Sincronizar e Compras. Mapa e câmera: redesenho completo.
  Celular médio (CPU 4×): editar 1 número no Estoque 2,0 s → 0,6 s; Talhão 0,42 s → 0,15 s.
- Compras: digitar quantidade/preço atualiza só a linha e o total (antes perdia o foco a cada letra).
- Puxar sem mudança na planilha não redesenha (o `_srv` — tempo de leitura — ficava fora da comparação).
- Envio automático de edições simples: confere com a planilha **uma vez**, 8 s depois da última edição
  (antes baixava a planilha inteira a cada número). Voltar ao app usa a checagem leve (hash), pedido
  antes dos dados. O puxar automático não fica parado por uma edição sem eco (puxa a cada ~1,5 min).
- Faixa/selo de sincronização calculados 1x por quadro; baixas pendentes enviadas uma de cada vez;
  formatadores de número criados uma vez; Painel e Demanda sem contas repetidas;
  `content-visibility` nos cartões do Campo/Talhão no celular.

## iPhone: zoom e girar a tela

- **Celular: a janela não rola — só o conteúdo** (`body{overflow:hidden}`, `#app{height:100%}`, `.main{overflow-y:auto}`)
  e o **menu de baixo é um pedaço normal do rodapé** (`position:static`, último item do flex), sem
  `position:fixed`. Motivo: no Safari do iPhone o menu fixo subia com a rolagem e ficava parado no meio da tela
  (com ou sem teclado). A barra do topo continua `sticky` dentro do `.main`; `route({toTop})` e `rolarTopo()`
  zeram o `.main`; `scrollIntoView` funciona igual. No computador nada muda.
- No celular, todo campo (input/select/textarea) tem letra de **16px**: com menos, o Safari do iPhone dá
  **zoom sozinho** ao tocar e a página fica ampliada (a barra de baixo ia parar no meio da tela).
- `text-size-adjust:100%`: o iPhone não aumenta a letra ao girar a tela.
- Ao girar a tela, o app trava a escala em 1 por um instante e solta (desfaz zoom que tenha ficado;
  o zoom com os dedos continua funcionando).

## Botões

- **Exportar** — baixa suas edições em JSON.
- **Restaurar** — descarta suas edições e volta aos dados originais.

## Estrutura

```
app/
├── index.html    layout + navegação
├── styles.css    design
├── app.js        engine de cálculo, telas e roteamento
├── data.json     dados extraídos da planilha (produtos, talhões, operações, preços)
└── README.md
```

## Atualizar os dados

`data.json` é gerado a partir do workbook. Para regerar após mudar a planilha,
use o extrator (ver `scripts/` na raiz do repositório) apontando para o
`PLANEJAMENTO_SAFRA_2627_ORIGINAL.xlsx`.
