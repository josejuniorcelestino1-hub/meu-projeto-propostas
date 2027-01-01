require('dotenv').config();
const express = require('express');
const { PrismaClient } = require('@prisma/client');

const app = express();
app.use(express.json());

// CORS básico para permitir o frontend da Vercel e testes locais
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    !origin ||
    origin.endsWith('.vercel.app') ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// 1. Rotas de status para evitar erro 404
app.get('/', (req, res) => {
  res.status(200).send('API de Propostas Online');
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// 2. Inicialização segura do Prisma (reutiliza instância em ambiente serverless)
const globalForPrisma = globalThis;
const databaseUrl = process.env.DATABASE_URL;

function createPrismaClient() {
  if (!databaseUrl) {
    return null;
  }
  try {
    return new PrismaClient({
      datasources: {
        db: { url: databaseUrl }
      }
    });
  } catch (error) {
    console.warn('Aviso ao inicializar o Prisma:', error.message);
    return null;
  }
}

const prisma = globalForPrisma.__prismaClient ?? createPrismaClient();
if (process.env.NODE_ENV !== 'production' && prisma) {
  globalForPrisma.__prismaClient = prisma;
}

// Rota para buscar propostas
app.get('/api/propostas', async (req, res) => {
  if (!prisma) {
    return res.status(500).json({ error: 'DATABASE_URL não configurada ou Prisma indisponível.' });
  }
  try {
    const propostas = await prisma.proposta.findMany();
    return res.json(propostas);
  } catch (error) {
    console.error('Erro ao buscar propostas:', error);
    return res.status(500).json({ error: error.message });
  }
});

// Rota para criar propostas
app.post('/api/propostas', async (req, res) => {
  if (!prisma) {
    return res.status(500).json({ error: 'DATABASE_URL não configurada ou Prisma indisponível.' });
  }
  const { cliente, valor, formaPagamento } = req.body;
  const valorNumero = Number(valor);
  if (!cliente || Number.isNaN(valorNumero)) {
    return res.status(400).json({ error: 'Campos cliente e valor válido são obrigatórios.' });
  }
  try {
    const novaProposta = await prisma.proposta.create({
      data: {
        cliente,
        valor: valorNumero,
        formaPagamento
      }
    });
    return res.status(201).json(novaProposta);
  } catch (error) {
    console.error('Erro ao criar proposta:', error);
    return res.status(500).json({ error: error.message });
  }
});

// 3. Exportação obrigatória para a Vercel
module.exports = app;

// 4. Inicialização local (só funciona na sua máquina)
if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Servidor rodando localmente na porta ${PORT}`);
  });
}
