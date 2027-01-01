require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const { PrismaClient } = require('@prisma/client');

const app = express();
app.use(express.json());

// 1. Rotas de status para evitar erro 404
app.get('/', (req, res) => {
  res.status(200).send('API de Propostas Online');
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// 2. Inicialização segura do banco e Prisma
let prisma;
try {
  const databaseUrl = process.env.DATABASE_URL;
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false }
  });
  prisma = new PrismaClient({
    datasourceUrl: databaseUrl
  });
} catch (error) {
  console.warn('Aviso ao inicializar o Prisma:', error.message);
}

// Rota para buscar propostas
app.get('/api/propostas', async (req, res) => {
  if (!prisma) {
    return res.status(500).json({ error: 'Erro de conexão com o banco de dados.' });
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
    return res.status(500).json({ error: 'Erro de conexão com o banco de dados.' });
  }
  const { cliente, valor, formaPagamento } = req.body;
  try {
    const novaProposta = await prisma.proposta.create({
      data: {
        cliente,
        valor: parseFloat(valor),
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
