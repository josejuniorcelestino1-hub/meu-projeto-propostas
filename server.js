require('dotenv').config();
const path = require('path');
const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PAGINA_PROPOSTAS = path.join(__dirname, 'servicos e propostas.html');

app.get('/', (req, res) => {
  res.sendFile(PAGINA_PROPOSTAS);
});

app.get('/health', (req, res) => {
  res.status(200).send('API de Propostas Online');
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

let prisma;
function getPrisma() {
  if (prisma) return prisma;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return null;
  try {
    const adapter = new PrismaPg({
      connectionString: databaseUrl,
      ssl: { rejectUnauthorized: false },
    });
    prisma = new PrismaClient({ adapter });
  } catch (error) {
    console.warn('Aviso ao inicializar o Prisma:', error.message);
    return null;
  }
  return prisma;
}

const texto = (valor, max = 255) =>
  typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, max) : null;

const numero = (valor) => {
  const n = Number.parseFloat(valor);
  return Number.isFinite(n) ? n : 0;
};

app.get('/api/propostas', async (req, res) => {
  const db = getPrisma();
  if (!db) {
    return res.status(503).json({ error: 'Banco de dados não configurado (DATABASE_URL ausente).' });
  }
  try {
    const propostas = await db.proposta.findMany({
      include: { servicos: true },
      orderBy: { createdAt: 'desc' },
    });
    return res.json(propostas);
  } catch (error) {
    console.error('Erro ao buscar propostas:', error);
    return res.status(500).json({ error: 'Erro ao buscar propostas.' });
  }
});

app.post('/api/propostas', async (req, res) => {
  const db = getPrisma();
  if (!db) {
    return res.status(503).json({ error: 'Banco de dados não configurado (DATABASE_URL ausente).' });
  }

  const body = req.body ?? {};
  const emailCliente = texto(body.emailCliente);
  const formaPagamento = texto(body.formaPagamento, 50);

  if (!emailCliente || !formaPagamento) {
    return res.status(400).json({ error: 'emailCliente e formaPagamento são obrigatórios.' });
  }

  const servicos = Array.isArray(body.servicos)
    ? body.servicos.slice(0, 100).map((s) => ({
        nome: texto(s?.nome ?? s?.name) ?? 'Serviço',
        quantidade: Math.max(1, Math.trunc(numero(s?.quantidade ?? s?.qty)) || 1),
        preco: numero(s?.preco ?? s?.price),
      }))
    : [];

  try {
    const novaProposta = await db.proposta.create({
      data: {
        razaoSocial: texto(body.razaoSocial),
        cnpj: texto(body.cnpj, 30),
        nomeCliente: texto(body.nomeCliente),
        emailCliente,
        telefoneCliente: texto(body.telefoneCliente, 30),
        empresaCliente: texto(body.empresaCliente),
        prazo: texto(body.prazo, 100),
        status: texto(body.status, 50) ?? 'Rascunho',
        validade: Math.trunc(numero(body.validade)) || 30,
        observacoes: texto(body.observacoes, 5000),
        formPagamento: formaPagamento,
        parcelas: String(body.parcelas ?? '1').slice(0, 10),
        subtotal: numero(body.subtotal),
        imposto: numero(body.imposto),
        desconto: numero(body.desconto),
        total: numero(body.total),
        servicos: { create: servicos },
      },
      include: { servicos: true },
    });
    return res.status(201).json(novaProposta);
  } catch (error) {
    console.error('Erro ao criar proposta:', error);
    return res.status(500).json({ error: 'Erro ao criar proposta.' });
  }
});

module.exports = app;

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Servidor rodando localmente na porta ${PORT}`);
  });
}
