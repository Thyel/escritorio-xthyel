// Escritório XTHYEL — servidor Node puro, sem dependências (padrão Bora Show).
// Persistência: Upstash Redis via REST (UPSTASH_REDIS_REST_URL/TOKEN) se
// configurado — banco próprio do escritório, projeto separado de qualquer outro.
// Sem Upstash, usa dados/estado.json local. Seed só se o estado estiver vazio;
// estado existente NUNCA é sobrescrito em deploy.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const RAIZ = __dirname;
const ARQ_ESTADO = path.join(RAIZ, "dados", "estado.json");
const CHAVE_REDIS = "escritorio:estado";

const ADMIN_USUARIO_ENV = String(process.env.ADMIN_USUARIO || "").trim();
const ADMIN_SENHA_ENV = String(process.env.ADMIN_SENHA || "");
const EQUIPE_TOKEN = String(process.env.EQUIPE_TOKEN || "");
const SETUP_CODE = String(process.env.SETUP_CODE || "");
const UPSTASH_URL = String(process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
const UPSTASH_TOKEN = String(process.env.UPSTASH_REDIS_REST_TOKEN || "");
const REDIS_ATIVO = !!(UPSTASH_URL && UPSTASH_TOKEN);

// ---------------------------------------------------------------- utilidades
const agora = () => new Date().toISOString();
const idNovo = (p) => p + "-" + crypto.randomBytes(6).toString("hex");
function texto(v, max) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 300);
}
function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function igualSeguro(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
// Senha só como hash scrypt (salt aleatório por senha).
function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(senha), salt, 64).toString("hex");
  return { salt, hash };
}
function confereSenha(senha, registro) {
  if (!registro || !registro.salt || !registro.hash) return false;
  const tentativa = crypto.scryptSync(String(senha), registro.salt, 64);
  const guardado = Buffer.from(registro.hash, "hex");
  return tentativa.length === guardado.length && crypto.timingSafeEqual(tentativa, guardado);
}
// Se a senha veio de variável de ambiente, ela só vive em memória como hash.
const ADMIN_ENV_HASH = ADMIN_SENHA_ENV ? hashSenha(ADMIN_SENHA_ENV) : null;

// ------------------------------------------------------------ estado inicial
// Dados reais de 25/12/2026 (pipeline.md / reunioes.md). Nada inventado.
function estadoInicial() {
  const ag = (id, nome, cargo, funcao, sala, status, nota) => ({ id, nome, cargo, funcao, sala, status, nota, atualizadoEm: "2026-12-25T21:00:00-03:00" });
  return {
    versao: 1,
    criadoEm: agora(),
    admin: null, // {usuario, salt, hash} quando criado no primeiro acesso
    segredoSessao: crypto.randomBytes(32).toString("hex"),
    indicadores: {
      meta: 500, metaData: "2027-01-05", faturado: 0, recorrente: 0,
      comerciosMapeados: 84, empresasFortaleza: 42,
      abordagensEnviadas: 0, carrosseisPublicados: 3
    },
    agentes: [
      ag("ceo", "Thyelzin", "CEO", "Comanda a agência e fecha a prioridade do dia.", "Sala Executiva", "trabalhando", "Fecha a prioridade do dia; só recebe cliente fechado, gasto ou bloqueio do chefe. Meta R$ 500 até 05/01/2027, faturado R$ 0."),
      ag("coo", "Rafael", "Diretor de Operações (COO)", "Comanda a fila do dia e destrava a equipe.", "Sala Executiva", "trabalhando", "Comanda a fila única do dia: ordem stories → 9 abordagens; destrava atrito interno sem chamar o chefe."),
      ag("cfo", "Camila", "Diretora Financeira (CFO)", "Cuida da meta, do faturado e do recorrente.", "Sala Executiva", "trabalhando", "Controla meta, faturado e recorrente reais (R$ 0 / R$ 0). Nenhum gasto sem o chefe."),
      ag("cto", "Lucas", "Diretor de Tecnologia (CTO)", "Cuida dos sistemas, limites e ferramentas.", "Sala Executiva", "monitorando", "Monitora o limite 429 do Instagram e a limitação do conector (não troca o nome do perfil), sem forçar a conta."),
      ag("fiscal", "Jorge", "Fiscal de Resultado", "Confere postou, abordou e respondeu, só com registro.", "Sala Executiva", "fiscalizando", "Confere postou/abordou/respondeu só com registro: 0 / 0 / 0 até aqui. Número sem prova não passa."),
      ag("qualificacao", "Beatriz", "Qualificação de leads", "Dá nota 0–100 e ordena a fila de ataque.", "Comercial", "trabalhando", "Nota 0–100 e ordem da fila; top 9 com Instagram verificado. Congela Reriutaba/Fortaleza fora do foco."),
      ag("sdr", "Thiago", "SDR", "Abre conversa com os comércios da fila.", "Comercial", "aguardando", "Dono da fila das 9 abordagens aprovadas, etapa 1 espaçada fora do pico. 0 enviadas: aguardando limite/liberação."),
      ag("copywriter", "Larissa", "Copywriter", "Escreve as mensagens e respostas de venda.", "Comercial", "trabalhando", "Etapas 2–4 e objeções prontas, preço só após interesse. Ajusta o tom só com conversa real registrada."),
      ag("closer", "Felipe", "Closer", "Fecha a venda e trata a objeção de preço.", "Comercial", "treinando", "Treino interno de objeção de preço e fechamento, sem baixar preço nem revelar piso."),
      ag("followup", "Juliana", "Follow-up", "Retoma quem não respondeu, com um toque leve.", "Comercial", "aguardando", "Um toque leve em 2 dias úteis para quem não responder; sem conversa aberta ainda."),
      ag("inteligencia", "Mariana", "Inteligência de mercado", "Pesquisa o mercado e valida as reservas.", "Marketing", "trabalhando", "Coleta nova pausada até a fila andar; só valida reservas sem Instagram verificado, sem chute."),
      ag("google-maps", "Diego", "Google Maps", "Varre os comércios e confere ficha e telefone.", "Marketing", "trabalhando", "84 comércios mapeados em Guaraciaba + São Benedito; reconfere ficha/telefone das reservas."),
      ag("instagram", "Sofia", "Instagram", "Opera o @xthyel e recupera os IDs dos leads.", "Marketing", "aguardando", "@xthyel conectado com 3 carrosséis no ar. Stories das capas barrados pelo 429; recuperar IDs dos 9 quando liberar."),
      ag("marketing", "Valentina", "Marketing e social media", "Cuida do perfil, dos posts e dos stories.", "Marketing", "trabalhando", "Bio e foto aplicadas, 3 carrosséis publicados. Stories das 6 capas e troca do nome do perfil aguardando execução."),
      ag("sites", "Matheus", "Sites", "Constrói os sites dos clientes.", "Tecnológico", "trabalhando", "Estrutura e preços de site definidos; nenhum site de cliente iniciado sem venda aprovada."),
      ag("automacao", "Enzo", "Automação", "Monta filas, registros e automações.", "Tecnológico", "trabalhando", "Fila e registro de envios/respostas sem automatizar spam; respeita o limite da plataforma."),
      ag("projetos", "Fernanda", "Gerente de projetos", "Organiza escopo, prazo e transferência.", "Operacional", "trabalhando", "Escopo e transferência prontos para a primeira venda; execução só com venda aprovada."),
      ag("catalogos", "Amanda", "Catálogos e cardápios", "Monta catálogos e cardápios online.", "Operacional", "trabalhando", "Cardápio demo de pizzaria aprovado em QA, rotulado como exemplo e pronto para a etapa 3."),
      ag("designer", "Alice", "Designer", "Cria as artes na identidade XTHYEL.", "Operacional", "trabalhando", "Identidade XTHYEL com 37 artes nos hex oficiais e logo oficial; capas dos 6 destaques conferidas."),
      ag("qa", "Bruno", "QA", "Revisa tudo com checklist antes de sair.", "Operacional", "revisando", "Porteira obrigatória: revisa inteiro com checklist antes de qualquer envio/publicação. Quem produz não aprova."),
      ag("entrega", "Carlos", "Entrega", "Entrega o serviço pronto ao cliente.", "Operacional", "aguardando", "Checklist de entrega pronto para o primeiro fechamento; nenhuma entrega ainda."),
      ag("suporte", "Patrícia", "Suporte e sucesso do cliente", "Cuida do pós-venda e do cliente.", "Operacional", "aguardando", "Roteiro de pós-venda pronto; sem cliente ainda, sucesso medido só com cliente real.")
    ],
    // Já aprovadas pelo chefe em 25/12/2026: aguardam execução/limite,
    // NÃO são pedido novo de aprovação.
    aprovacoes: [
      { id: "ap-stories-capas", titulo: "Publicar os stories das 6 capas de destaque", descricao: "Capas finais conferidas nos hex oficiais. Tentativa barrada pelo limite diário do Instagram (429); retentar quando o limite virar.", responsavel: "marketing", status: "aprovado_aguardando", criadoEm: "2026-12-25T18:27:00-03:00", decididoEm: "2026-12-25T21:00:00-03:00", decisaoNota: "Aprovado pelo chefe em 25/12/2026 — aguardando o limite do Instagram virar." },
      { id: "ap-9-abordagens", titulo: "Enviar a etapa 1 das 9 abordagens pelo @xthyel", descricao: "9 aberturas personalizadas aprovadas em QA separado, por nota e espaçadas fora do pico. 0 enviadas: faltam IDs dos leads e a busca está parada pelo 429.", responsavel: "sdr", status: "aprovado_aguardando", criadoEm: "2026-12-25T18:27:00-03:00", decididoEm: "2026-12-25T21:00:00-03:00", decisaoNota: "Aprovado pelo chefe em 25/12/2026 — aguardando execução/limite." },
      { id: "ap-nome-perfil", titulo: "Trocar o nome do perfil @xthyel", descricao: "O nome continua “Thyel” porque o conector não troca nome; a troca é feita na conta. Nome comercial fechado: XTHYEL | Cardápio e Catálogo Online.", responsavel: "marketing", status: "aprovado_aguardando", criadoEm: "2026-12-25T18:27:00-03:00", decididoEm: "2026-12-25T21:00:00-03:00", decisaoNota: "Aprovado pelo chefe em 25/12/2026 — aguardando execução na conta." }
    ],
    historicoAprovacoes: [],
    atas: [
      { id: "ata-1", titulo: "Reunião geral nº 1 — plano de amanhã (26/12)", data: "2026-12-25T18:27:00-03:00", resumo: "Faturado R$ 0, recorrente R$ 0, 0 abordagens enviadas, 3 carrosséis publicados no @xthyel, stories das 6 capas barrados pelo 429, destaques não criados e nome do perfil ainda “Thyel”. Base de leads em Guaraciaba + São Benedito com top 9 de Instagram verificado; após o turno das 19h43, total de 84 comércios mapeados nas duas cidades.", decisoes: ["Ordem de amanhã: stories das capas primeiro quando o limite virar, depois as 9 abordagens por nota, espaçadas e fora do pico (Thiago, SDR + Valentina, Marketing).", "Congelar Reriutaba/Fortaleza no leads.csv; foco Guaraciaba + São Benedito (Beatriz, Qualificação).", "Prospecção para de coletar lead novo até a fila dos 9 andar; só validar reservas sem Instagram verificado (Mariana, Inteligência).", "Demos rotuladas como exemplo prontas para a etapa 3 (Amanda, Catálogos).", "Bruno (QA) como porteira obrigatória: handles/IDs, capas e aberturas reconferidos antes de qualquer clique.", "Jorge (Fiscal) cobra registro de cada tentativa, inclusive erro 429; sem registro, não aconteceu.", "Felipe (Closer) e Juliana (Follow-up) treinam objeções e follow-up único em 2 dias úteis, preço só após interesse.", "Capas dos 6 destaques finais conferidas, prontas para retentar (Alice, Designer).", "Monitorar o 429 sem forçar a conta (Lucas, CTO)."] },
      { id: "ata-2", titulo: "Reunião geral nº 2 — o que funcionou e o que não funcionou", data: "2026-12-25T18:28:00-03:00", resumo: "Funcionou montar base e material: leads registrados, top 9 verificado, kit comercial e cardápio demo aprovados em QA, identidade com 37 artes e 3 carrosséis no ar. Não funcionou converter: R$ 0 faturado, 0 abordagens, stories barrados pelo 429. Gargalo é execução externa travada por limite/aprovação e falta de IDs, não falta de lead nem de arte.", decisoes: ["Fila única e curta: parar volume novo até a primeira conversa real andar (Rafael, COO).", "Congelar Reriutaba/Fortaleza no leads.csv e manter ordem por nota (Beatriz, Qualificação).", "Pausar coleta nova; validar só reservas sem Instagram verificado (Mariana, Inteligência).", "Bruno (QA) separado como porteira obrigatória antes de qualquer envio/publicação.", "Registro de cada tentativa inclusive 429; Jorge (Fiscal) cobra todo dia.", "Demos rotuladas e checklists de entrega/suporte prontos para a etapa 3 e a primeira venda.", "Treino interno de objeções/follow-up único, preço só após interesse (Felipe, Closer).", "Monitorar o 429 sem forçar a conta e documentar os limites do conector (Lucas, CTO)."] }
    ],
    atividade: [
      { id: "at-1", data: "2026-12-25T21:00:00-03:00", agente: "equipe", texto: "Turno de estudo das 21h: 7 frentes pesquisaram fontes novas (486 linhas em conhecimento/), QA separado aprovou 7/7 com ressalvas. 0 mensagens, 0 publicações, 0 gasto. Faturado R$ 0." },
      { id: "at-2", data: "2026-12-25T19:43:00-03:00", agente: "coo", texto: "Prospecção em segmentos pouco varridos: +8 leads verificados (notas 80–86), total 84 comércios em Guaraciaba + São Benedito. Nenhuma mensagem enviada." },
      { id: "at-3", data: "2026-12-25T18:52:00-03:00", agente: "equipe", texto: "Turno de estudo noturno: 6 departamentos + biblioteca de livros por cargo, 7 arquivos com fonte/link/data. QA separado aprovou os 7." },
      { id: "at-4", data: "2026-12-25T18:28:00-03:00", agente: "coo", texto: "Reunião geral nº 2 registrada: gargalo é execução externa/limite, não falta de lead ou arte. Fila única e curta decidida." },
      { id: "at-5", data: "2026-12-25T18:27:00-03:00", agente: "coo", texto: "Reunião geral nº 1 registrada: plano de 26/12 com função de cada agente, ordem stories → abordagens." },
      { id: "at-6", data: "2026-12-25T18:20:00-03:00", agente: "marketing", texto: "@xthyel publicado: foto com símbolo oficial, bio ampla e 3 carrosséis no ar. Stories das capas barrados pelo 429; destaques não criados." }
    ],
    pedidoReuniao: null,
    tarefas: [] // o que o Thyelzin resolve e passa pra baixo pra equipe executar
  };
}

// ------------------------------------------------------------- persistência
let estado = null;
let redisCarregado = false; // só salva no Redis depois de carregar (nunca no escuro)
let filaSalvar = Promise.resolve();

async function redisCmd(comando) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(UPSTASH_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + UPSTASH_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify(comando),
      signal: ctrl.signal
    });
    const corpo = await r.json().catch(() => null);
    if (!r.ok || !corpo || corpo.error) throw new Error("Upstash HTTP " + r.status + (corpo && corpo.error ? ": " + corpo.error : ""));
    return corpo.result;
  } finally { clearTimeout(timer); }
}
function lerArquivoLocal() {
  try {
    const bruto = fs.readFileSync(ARQ_ESTADO, "utf8");
    const dados = JSON.parse(bruto);
    return dados && typeof dados === "object" ? dados : null;
  } catch { return null; }
}
function salvarArquivoLocal() {
  try {
    fs.mkdirSync(path.dirname(ARQ_ESTADO), { recursive: true });
    const tmp = ARQ_ESTADO + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(estado, null, 2));
    fs.renameSync(tmp, ARQ_ESTADO);
  } catch (e) { console.log("ERRO ao salvar arquivo local: " + e.message); }
}
function salvar() {
  salvarArquivoLocal();
  if (!REDIS_ATIVO || !redisCarregado) return;
  const copia = JSON.stringify(estado);
  filaSalvar = filaSalvar
    .then(() => redisCmd(["SET", CHAVE_REDIS, copia]))
    .catch((e) => console.log("ERRO ao salvar no Redis (segue no arquivo/cache): " + e.message));
}
async function carregarEstado() {
  const local = lerArquivoLocal();
  if (REDIS_ATIVO) {
    try {
      const bruto = await redisCmd(["GET", CHAVE_REDIS]);
      if (bruto) {
        estado = JSON.parse(bruto);
        console.log("Persistência externa ATIVA (Upstash Redis): estado sobrevive a deploy.");
      } else if (local) {
        estado = local; // migra o arquivo local para o Redis
        await redisCmd(["SET", CHAVE_REDIS, JSON.stringify(estado), "NX"]);
        console.log("Redis: estado migrado do arquivo local.");
      } else {
        estado = estadoInicial();
        await redisCmd(["SET", CHAVE_REDIS, JSON.stringify(estado), "NX"]);
        console.log("Redis vazio: seed inicial gravado (só porque estava vazio).");
      }
      redisCarregado = true;
      salvarArquivoLocal();
      return;
    } catch (e) {
      // Não sobrescreve nada no escuro: serve o local/seed em memória e
      // tenta carregar de novo; salvar() no Redis fica bloqueado até lá.
      console.log("ERRO ao carregar do Redis, usando arquivo local por enquanto: " + e.message);
      estado = local || estadoInicial();
      setTimeout(() => { carregarEstado().catch(() => {}); }, 30000).unref?.();
      return;
    }
  }
  estado = local || estadoInicial();
  if (!local) salvarArquivoLocal();
  console.log("Persistência local em dados/estado.json (defina UPSTASH_* no Render para sobreviver a deploy).");
}
function completarEstado() {
  // Garante campos novos sem apagar o que já existe.
  const base = estadoInicial();
  for (const k of Object.keys(base)) if (estado[k] === undefined) estado[k] = base[k];
  // Nome próprio, cargo e função vêm do cadastro oficial (por id), sem
  // tocar em status/nota/sala já registrados pela equipe.
  if (Array.isArray(estado.agentes)) {
    for (const oficial of base.agentes) {
      const atual = estado.agentes.find((a) => a.id === oficial.id);
      if (atual) { atual.nome = oficial.nome; atual.cargo = oficial.cargo; atual.funcao = oficial.funcao; }
      else estado.agentes.push(oficial);
    }
  }
  if (!estado.segredoSessao) estado.segredoSessao = crypto.randomBytes(32).toString("hex");
}
function estadoPublico() {
  const copia = JSON.parse(JSON.stringify(estado));
  delete copia.admin;
  delete copia.segredoSessao;
  copia.persistencia = REDIS_ATIVO ? "upstash" : "local";
  return copia;
}
function registrarAtividade(agente, textoAtiv) {
  estado.atividade.unshift({ id: idNovo("at"), data: agora(), agente: texto(agente, 40) || "equipe", texto: texto(textoAtiv, 600) });
  estado.atividade = estado.atividade.slice(0, 200);
}

// ------------------------------------------------------------------- sessão
function assinar(payloadB64) {
  return crypto.createHmac("sha256", estado.segredoSessao).update(payloadB64).digest("base64url");
}
function criarCookieSessao(usuario, req) {
  const payload = Buffer.from(JSON.stringify({ u: usuario, exp: Date.now() + 7 * 24 * 3600 * 1000 })).toString("base64url");
  const valor = payload + "." + assinar(payload);
  const seguro = String(req.headers["x-forwarded-proto"] || "").includes("https") ? "; Secure" : "";
  return "sessao=" + valor + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + 7 * 24 * 3600 + seguro;
}
function usuarioLogado(req) {
  const bruto = String(req.headers.cookie || "");
  const par = bruto.split(";").map((s) => s.trim()).find((s) => s.startsWith("sessao="));
  if (!par) return null;
  const valor = par.slice("sessao=".length);
  const [payload, assinatura] = valor.split(".");
  if (!payload || !assinatura || !igualSeguro(assinatura, assinar(payload))) return null;
  try {
    const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!dados.u || !dados.exp || dados.exp < Date.now()) return null;
    return dados.u;
  } catch { return null; }
}
function precisaSetup() {
  return !(ADMIN_USUARIO_ENV && ADMIN_SENHA_ENV) && !(estado.admin && estado.admin.usuario);
}
// Sem ADMIN_* de ambiente, o setup so abre com SETUP_CODE configurado:
// publicar sem os dois nunca deixa o primeiro visitante criar o login.
function setupBloqueado() {
  return precisaSetup() && !SETUP_CODE;
}

// Rate limit de login: 8 falhas por IP em 10 minutos.
const falhasLogin = new Map();
function loginBloqueado(ip) {
  const reg = falhasLogin.get(ip);
  if (!reg) return false;
  if (Date.now() - reg.desde > 10 * 60 * 1000) { falhasLogin.delete(ip); return false; }
  return reg.n >= 8;
}
function registrarFalhaLogin(ip) {
  const reg = falhasLogin.get(ip);
  if (!reg || Date.now() - reg.desde > 10 * 60 * 1000) falhasLogin.set(ip, { n: 1, desde: Date.now() });
  else reg.n += 1;
}

// --------------------------------------------------------------------- HTTP
const ARQUIVOS_PUBLICOS = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json; charset=utf-8"]],
  ["/sw.js", ["sw.js", "text/javascript; charset=utf-8"]],
  ["/assets/logo.png", ["assets/logo.png", "image/png"]],
  ["/assets/simbolo.png", ["assets/simbolo.png", "image/png"]],
  ["/assets/simbolo-sem-fundo.png", ["assets/simbolo-sem-fundo.png", "image/png"]],
  ["/favicon.ico", ["assets/simbolo.png", "image/png"]]
]);
function cabecalhosSeguranca(res) {
  res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}
function responderJson(res, status, dados, extra) {
  cabecalhosSeguranca(res);
  res.writeHead(status, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, extra || {}));
  res.end(JSON.stringify(dados));
}
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let tamanho = 0;
    const partes = [];
    req.on("data", (c) => {
      tamanho += c.length;
      if (tamanho > 64 * 1024) { reject(new Error("corpo grande demais")); req.destroy(); return; }
      partes.push(c);
    });
    req.on("end", () => {
      if (!partes.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8"))); }
      catch { reject(new Error("JSON inválido")); }
    });
    req.on("error", reject);
  });
}
function equipeAutorizada(req) {
  if (!EQUIPE_TOKEN) return false;
  const cab = String(req.headers.authorization || "");
  if (!cab.startsWith("Bearer ")) return false;
  return igualSeguro(cab.slice(7).trim(), EQUIPE_TOKEN);
}

const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const rota = url.pathname;
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

    // Arquivos públicos (whitelist: server.js e dados/ nunca são servidos)
    if (req.method === "GET" && ARQUIVOS_PUBLICOS.has(rota)) {
      const [arquivo, tipo] = ARQUIVOS_PUBLICOS.get(rota);
      cabecalhosSeguranca(res);
      res.writeHead(200, { "Content-Type": tipo, "Cache-Control": arquivo.endsWith(".png") ? "public, max-age=86400" : "no-cache" });
      const caminho = path.join(RAIZ, arquivo);
      if (fs.existsSync(caminho)) { fs.createReadStream(caminho).pipe(res); return; }
      // Repo sem binários: PNG servido do base64 em assets-data.js
      try {
        const dados = require("./assets-data.js");
        const b64 = dados[path.basename(arquivo)];
        if (b64) { res.end(Buffer.from(b64, "base64")); return; }
      } catch {}
      res.end();
      return;
    }
    if (rota === "/api/saude" && req.method === "GET") {
      return responderJson(res, 200, { ok: true, persistencia: REDIS_ATIVO ? "upstash" : "local" });
    }
    if (rota === "/api/sessao" && req.method === "GET") {
      return responderJson(res, 200, { logado: !!usuarioLogado(req), precisaSetup: precisaSetup(), setupExigeCodigo: !!SETUP_CODE, setupBloqueado: setupBloqueado() });
    }

    if (rota === "/api/setup" && req.method === "POST") {
      if (!precisaSetup()) return responderJson(res, 403, { erro: "Setup já fechado: o usuário do chefe já existe." });
      if (setupBloqueado()) return responderJson(res, 403, { erro: "Setup recusado: defina SETUP_CODE (ou ADMIN_USUARIO e ADMIN_SENHA) nas variáveis do Render e faça novo deploy." });
      const corpo = await lerCorpo(req);
      if (!igualSeguro(texto(corpo.codigo, 200), SETUP_CODE)) {
        return responderJson(res, 401, { erro: "Código de setup incorreto." });
      }
      const usuario = texto(corpo.usuario, 60);
      const senha = String(corpo.senha || "");
      if (usuario.length < 2) return responderJson(res, 400, { erro: "Informe um usuário." });
      if (senha.length < 6) return responderJson(res, 400, { erro: "A senha precisa de pelo menos 6 caracteres." });
      const { salt, hash } = hashSenha(senha);
      estado.admin = { usuario, salt, hash, criadoEm: agora() };
      registrarAtividade("sistema", "Usuário do chefe criado no primeiro acesso; setup fechado.");
      salvar();
      return responderJson(res, 200, { ok: true }, { "Set-Cookie": criarCookieSessao(usuario, req) });
    }

    if (rota === "/api/login" && req.method === "POST") {
      if (loginBloqueado(ip)) return responderJson(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos e tente de novo." });
      const corpo = await lerCorpo(req);
      const usuario = texto(corpo.usuario, 60);
      const senha = String(corpo.senha || "");
      let ok = false;
      if (ADMIN_USUARIO_ENV && ADMIN_SENHA_ENV) {
        ok = igualSeguro(usuario, ADMIN_USUARIO_ENV) && confereSenha(senha, ADMIN_ENV_HASH);
      } else if (estado.admin) {
        ok = igualSeguro(usuario, estado.admin.usuario) && confereSenha(senha, estado.admin);
      }
      if (!ok) {
        registrarFalhaLogin(ip);
        return responderJson(res, 401, { erro: "Usuário ou senha incorretos." });
      }
      falhasLogin.delete(ip);
      return responderJson(res, 200, { ok: true }, { "Set-Cookie": criarCookieSessao(usuario, req) });
    }

    if (rota === "/api/logout" && req.method === "POST") {
      return responderJson(res, 200, { ok: true }, { "Set-Cookie": "sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
    }

    // ---- Área do chefe (só logado) ----
    if (rota === "/api/estado" && req.method === "GET") {
      if (!usuarioLogado(req)) return responderJson(res, 401, { erro: "Faça login para ver o escritório." });
      return responderJson(res, 200, estadoPublico());
    }
    if (rota === "/api/aprovacoes/decidir" && req.method === "POST") {
      if (!usuarioLogado(req)) return responderJson(res, 401, { erro: "Faça login para decidir." });
      const corpo = await lerCorpo(req);
      const item = estado.aprovacoes.find((a) => a.id === texto(corpo.id, 80));
      if (!item) return responderJson(res, 404, { erro: "Pedido não encontrado (talvez já decidido)." });
      if (String(item.status).startsWith("triagem")) return responderJson(res, 409, { erro: "Este pedido ainda está na escalada CEO → COO → Thyelzin; só chega ao chefe se o Thyelzin não resolver." });
      if (item.status !== "pendente") return responderJson(res, 409, { erro: "Este item já foi aprovado e aguarda execução; não precisa decidir de novo." });
      const decisao = texto(corpo.decisao, 20);
      if (decisao !== "aprovar" && decisao !== "recusar") return responderJson(res, 400, { erro: "Decisão deve ser aprovar ou recusar." });
      item.status = decisao === "aprovar" ? "aprovado" : "recusado";
      item.decididoEm = agora();
      estado.aprovacoes = estado.aprovacoes.filter((a) => a.id !== item.id);
      estado.historicoAprovacoes.unshift(item);
      registrarAtividade("chefe", (decisao === "aprovar" ? "Chefe APROVOU: " : "Chefe RECUSOU: ") + item.titulo);
      salvar();
      return responderJson(res, 200, { ok: true, estado: estadoPublico() });
    }
    if (rota === "/api/reuniao-geral" && req.method === "POST") {
      if (!usuarioLogado(req)) return responderJson(res, 401, { erro: "Faça login para chamar a reunião." });
      const corpo = await lerCorpo(req).catch(() => ({}));
      estado.pedidoReuniao = { id: idNovo("reu"), pedidoEm: agora(), tema: texto(corpo.tema, 200) || "Reunião geral chamada pelo chefe", status: "aguardando_equipe" };
      registrarAtividade("chefe", "Chefe chamou reunião geral pelo escritório: " + estado.pedidoReuniao.tema);
      salvar();
      return responderJson(res, 200, { ok: true, estado: estadoPublico() });
    }

    // ---- API da equipe (Bearer EQUIPE_TOKEN) ----
    if (rota.startsWith("/api/equipe/")) {
      if (!EQUIPE_TOKEN) return responderJson(res, 503, { erro: "EQUIPE_TOKEN não definido no servidor; API da equipe recusada." });
      if (!equipeAutorizada(req)) return responderJson(res, 401, { erro: "Token da equipe inválido." });
      const corpo = await lerCorpo(req);

      if (rota === "/api/equipe/status" && req.method === "POST") {
        const alvo = texto(corpo.agente, 80).toLowerCase();
        const agente = estado.agentes.find((a) => a.id === alvo || a.nome.toLowerCase() === alvo || String(a.cargo || "").toLowerCase() === alvo);
        if (!agente) return responderJson(res, 404, { erro: "Agente não encontrado. Use o id (ex.: sdr, qa, ceo) ou o nome (ex.: Thiago, Bruno)." });
        if (corpo.status !== undefined) agente.status = texto(corpo.status, 40) || agente.status;
        if (corpo.nota !== undefined) agente.nota = texto(corpo.nota, 600);
        if (corpo.sala !== undefined) agente.sala = texto(corpo.sala, 60) || agente.sala;
        agente.atualizadoEm = agora();
        registrarAtividade(agente.id, agente.nome + " agora está " + agente.status + (agente.nota ? ": " + agente.nota : ""));
        salvar();
        return responderJson(res, 200, { ok: true, agente });
      }
      if (rota === "/api/equipe/indicadores" && req.method === "POST") {
        const campos = ["meta", "faturado", "recorrente", "comerciosMapeados", "empresasFortaleza", "abordagensEnviadas", "carrosseisPublicados"];
        for (const c of campos) {
          if (corpo[c] !== undefined) {
            const n = numero(corpo[c]);
            if (n === null || n < 0) return responderJson(res, 400, { erro: "Indicador inválido: " + c });
            estado.indicadores[c] = n;
          }
        }
        if (corpo.metaData !== undefined) estado.indicadores.metaData = texto(corpo.metaData, 20);
        registrarAtividade("equipe", "Indicadores atualizados pela equipe: faturado R$ " + estado.indicadores.faturado + ", recorrente R$ " + estado.indicadores.recorrente + ".");
        salvar();
        return responderJson(res, 200, { ok: true, indicadores: estado.indicadores });
      }
      if (rota === "/api/equipe/aprovacao" && req.method === "POST") {
        const titulo = texto(corpo.titulo, 200);
        if (!titulo) return responderJson(res, 400, { erro: "Informe o título do pedido." });
        // Hierarquia (chefe, 25/12/2026): cargos e salas como estão, com o
        // Thyelzin acrescentado antes do chefe. Escalada: CEO -> COO ->
        // Thyelzin -> chefe, e só chega ao chefe se o Thyelzin não resolver.
        // Resolvido pelo Thyelzin, volta pra baixo como tarefa/orientação
        // para a equipe executar, registrado.
        const item = {
          id: idNovo("ap"), titulo, descricao: texto(corpo.descricao, 800),
          responsavel: texto(corpo.responsavel, 60) || "equipe",
          status: "triagem_ceo", criadoEm: agora()
        };
        estado.aprovacoes.unshift(item);
        registrarAtividade(item.responsavel, "Novo pedido na escalada (CEO → COO → Thyelzin → chefe): " + titulo);
        salvar();
        return responderJson(res, 201, { ok: true, aprovacao: item });
      }
      if (rota === "/api/equipe/triagem" && req.method === "POST") {
        const item = estado.aprovacoes.find((a) => a.id === texto(corpo.id, 80));
        if (!item) return responderJson(res, 404, { erro: "Pedido não encontrado (talvez já triado/decidido)." });
        const etapas = { triagem_ceo: "CEO", triagem_coo: "COO", triagem: "Thyelzin" };
        if (!etapas[item.status]) return responderJson(res, 409, { erro: "Este pedido não está em triagem (CEO → COO → Thyelzin)." });
        const etapa = etapas[item.status];
        const acao = texto(corpo.acao, 20);
        const orientacao = texto(corpo.orientacao, 800);
        if (!["subir", "resolver", "devolver"].includes(acao)) {
          return responderJson(res, 400, { erro: "Ação de triagem deve ser subir, resolver ou devolver." });
        }
        if (acao !== "subir" && !orientacao) {
          return responderJson(res, 400, { erro: "Informe a orientação para ensinar a equipe ao resolver/devolver." });
        }
        item.triagem = { acao, orientacao, em: agora(), por: etapa, etapa };
        if (acao === "subir") {
          // Sobe um degrau: CEO -> COO -> Thyelzin -> chefe (só se o
          // Thyelzin não conseguir resolver é que chega ao chefe).
          item.status = item.status === "triagem_ceo" ? "triagem_coo"
            : item.status === "triagem_coo" ? "triagem" : "pendente";
          const destino = { triagem_coo: "COO", triagem: "Thyelzin", pendente: "chefe" }[item.status];
          registrarAtividade(item.status === "pendente" ? "ceo" : item.responsavel,
            etapa + " escalou para " + destino + ": " + item.titulo + (orientacao ? " Orientação: " + orientacao : ""));
        } else {
          item.status = acao === "resolver" ? "resolvido_interno" : "devolvido";
          item.decididoEm = agora();
          estado.aprovacoes = estado.aprovacoes.filter((a) => a.id !== item.id);
          estado.historicoAprovacoes.unshift(item);
          if (acao === "resolver") {
            // Resolvido: volta pra baixo como tarefa para a equipe executar.
            if (!Array.isArray(estado.tarefas)) estado.tarefas = [];
            estado.tarefas.unshift({
              id: idNovo("tar"), titulo: item.titulo, orientacao,
              responsavel: item.responsavel, status: "para_executar",
              origemAprovacao: item.id, criadoEm: agora()
            });
            estado.tarefas = estado.tarefas.slice(0, 50);
          }
          registrarAtividade("ceo", (acao === "resolver"
            ? etapa + " resolveu e passou pra baixo pra equipe executar (não subiu ao chefe): "
            : etapa + " devolveu para a equipe corrigir: ") + item.titulo + " Orientação: " + orientacao);
        }
        salvar();
        return responderJson(res, 200, { ok: true, aprovacao: item });
      }
      if (rota === "/api/equipe/tarefa/concluir" && req.method === "POST") {
        if (!Array.isArray(estado.tarefas)) estado.tarefas = [];
        const tarefa = estado.tarefas.find((t) => t.id === texto(corpo.id, 80));
        if (!tarefa) return responderJson(res, 404, { erro: "Tarefa não encontrada." });
        tarefa.status = "concluida";
        tarefa.concluidaEm = agora();
        registrarAtividade(tarefa.responsavel, "Tarefa executada pela equipe: " + tarefa.titulo);
        salvar();
        return responderJson(res, 200, { ok: true, tarefa });
      }
      if (rota === "/api/equipe/ata" && req.method === "POST") {
        const titulo = texto(corpo.titulo, 200);
        if (!titulo) return responderJson(res, 400, { erro: "Informe o título da ata." });
        const decisoes = Array.isArray(corpo.decisoes) ? corpo.decisoes.map((d) => texto(d, 400)).filter(Boolean).slice(0, 30) : [];
        const ata = { id: idNovo("ata"), titulo, data: texto(corpo.data, 40) || agora(), resumo: texto(corpo.resumo, 2000), decisoes };
        estado.atas.unshift(ata);
        if (estado.pedidoReuniao && corpo.concluirPedido !== false) estado.pedidoReuniao = null;
        registrarAtividade("equipe", "Ata registrada: " + titulo);
        salvar();
        return responderJson(res, 201, { ok: true, ata });
      }
      if (rota === "/api/equipe/atividade" && req.method === "POST") {
        const txt = texto(corpo.texto, 600);
        if (!txt) return responderJson(res, 400, { erro: "Informe o texto da atividade." });
        registrarAtividade(texto(corpo.agente, 40) || "equipe", txt);
        salvar();
        return responderJson(res, 201, { ok: true });
      }
      if (rota === "/api/equipe/reuniao" && req.method === "POST") {
        if (texto(corpo.status, 30) === "concluida") {
          estado.pedidoReuniao = null;
          registrarAtividade("equipe", "Pedido de reunião geral concluído pela equipe.");
          salvar();
          return responderJson(res, 200, { ok: true });
        }
        return responderJson(res, 400, { erro: "Use status: concluida." });
      }
      return responderJson(res, 404, { erro: "Rota da equipe não encontrada." });
    }

    cabecalhosSeguranca(res);
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Não encontrado.");
  } catch (e) {
    console.log("ERRO: " + e.message);
    if (!res.headersSent) responderJson(res, 500, { erro: "Erro interno." });
    else res.end();
  }
});

carregarEstado()
  .then(() => { completarEstado(); salvarArquivoLocal(); })
  .catch((e) => { console.log("ERRO ao carregar estado: " + e.message); estado = estado || estadoInicial(); })
  .finally(() => servidor.listen(PORT, () => console.log("Escritório XTHYEL no ar na porta " + PORT)));
