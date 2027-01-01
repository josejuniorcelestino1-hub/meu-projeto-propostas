require('dotenv').config({ path: ['.env.development.local', '.env'], quiet: true });
const path = require('path');
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

if (!supabase) {
  console.warn('Supabase nao configurado: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
}

const STATUS_PERMITIDOS = ['Rascunho', 'Em analise', 'Aprovado'];
const FORMAS_PAGAMENTO = ['pix', 'boleto', 'cartao', 'parcelado'];

const texto = (valor, max = 500) => {
  if (valor === undefined || valor === null) return null;
  const limpo = String(valor).trim().slice(0, max);
  return limpo === '' ? null : limpo;
};

const dinheiro = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;

// Pagina do front-end
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'servicos e propostas.html'));
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, supabase: Boolean(supabase) });
});

// Lista as propostas com seus servicos
app.get('/api/propostas', async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: 'Erro de conexao com o banco de dados.' });
  }
  const { data, error } = await supabase
    .from('propostas')
    .select('*, servicos:servicos_proposta(id, nome, quantidade, preco)')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    console.error('Erro ao buscar propostas:', error);
    return res.status(500).json({ error: 'Erro ao buscar propostas.' });
  }
  return res.json(data);
});

// Cria uma proposta e seus servicos
app.post('/api/propostas', async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: 'Erro de conexao com o banco de dados.' });
  }

  const body = req.body || {};
  const nomeCliente = texto(body.nomeCliente, 200);
  const emailCliente = texto(body.emailCliente, 200);
  const formaPagamento = texto(body.formaPagamento, 20);

  if (!nomeCliente || !emailCliente || !/^\S+@\S+\.\S+$/.test(emailCliente)) {
    return res.status(400).json({ error: 'Nome e email validos do cliente sao obrigatorios.' });
  }
  if (!FORMAS_PAGAMENTO.includes(formaPagamento)) {
    return res.status(400).json({ error: 'Forma de pagamento invalida.' });
  }

  const servicos = Array.isArray(body.servicos) ? body.servicos : [];
  if (servicos.length === 0 || servicos.length > 100) {
    return res.status(400).json({ error: 'Informe entre 1 e 100 servicos.' });
  }

  const itens = [];
  for (const servico of servicos) {
    const nome = texto(servico && servico.name, 200);
    const quantidade = Number(servico && servico.qty);
    const preco = Number(servico && servico.price);
    if (!nome || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 10000) {
      return res.status(400).json({ error: 'Servico com nome ou quantidade invalida.' });
    }
    if (!Number.isFinite(preco) || preco < 0) {
      return res.status(400).json({ error: 'Servico com preco invalido.' });
    }
    itens.push({ nome, quantidade, preco: dinheiro(preco) });
  }

  // Totais recalculados no servidor
  const subtotal = dinheiro(itens.reduce((soma, item) => soma + item.quantidade * item.preco, 0));
  const imposto = Math.max(0, dinheiro(body.imposto || 0));
  const desconto = Math.max(0, dinheiro(body.desconto || 0));
  const total = Math.max(0, dinheiro(subtotal + imposto - desconto));

  const status = STATUS_PERMITIDOS.includes(body.status) ? body.status : 'Rascunho';
  const validade = Number.parseInt(body.validade, 10);

  const proposta = {
    razao_social: texto(body.razaoSocial, 200),
    cnpj: texto(body.cnpj, 30),
    nome_cliente: nomeCliente,
    email_cliente: emailCliente,
    cpf_cnpj_cliente: texto(body.cpfCnpjCliente, 30),
    telefone_cliente: texto(body.telefoneCliente, 30),
    empresa_cliente: texto(body.empresaCliente, 200),
    cep_cliente: texto(body.cepCliente, 15),
    rua_cliente: texto(body.ruaCliente, 200),
    numero_cliente: texto(body.numeroCliente, 20),
    bairro_cliente: texto(body.bairroCliente, 100),
    cidade_cliente: texto(body.cidadeCliente, 100),
    estado_cliente: texto(body.estadoCliente, 2),
    prazo: texto(body.prazo, 100),
    status,
    validade: Number.isInteger(validade) && validade > 0 && validade <= 365 ? validade : 30,
    observacoes: texto(body.observacoes, 2000),
    forma_pagamento: formaPagamento,
    parcelas: texto(body.parcelas, 20) || '1',
    subtotal,
    imposto,
    desconto,
    total,
  };

  const { data: criada, error: erroProposta } = await supabase
    .from('propostas')
    .insert(proposta)
    .select('id')
    .single();

  if (erroProposta) {
    console.error('Erro ao criar proposta:', erroProposta);
    return res.status(500).json({ error: 'Erro ao salvar a proposta.' });
  }

  const { error: erroServicos } = await supabase
    .from('servicos_proposta')
    .insert(itens.map((item) => ({ ...item, proposta_id: criada.id })));

  if (erroServicos) {
    console.error('Erro ao salvar servicos:', erroServicos);
    await supabase.from('propostas').delete().eq('id', criada.id);
    return res.status(500).json({ error: 'Erro ao salvar os servicos da proposta.' });
  }

  return res.status(201).json({ id: criada.id, total, pagamento: null });
});

module.exports = app;

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Servidor rodando localmente na porta ${PORT}`);
  });
}
