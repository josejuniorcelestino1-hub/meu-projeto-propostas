require ('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg')
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@prisma/client');

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, 
  ssl: { rejectUnauthorized: false }, 
});
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'API de propostas no ar'});
});
// Rota para salvar a proposta completa no banco de dados
app.post('/api/propostas', async (req, res) => {
  try {
    const {
      razaoSocial,
      cnpj,
      nomeCliente,
      emailCliente,
      telefoneCliente,
      empresaCliente,
      prazo,
      status,
      validade,
      observacoes,
      chavePix,
      formaPagamento,
      parcelas,
      subtotal,
      imposto,
      desconto,
      total,
      servicos = []
    } = req.body;

    if (!nomeCliente || !emailCliente) {
      return res.status(400).json({ error: 'Nome e Email do cliente são obrigatórios.' });
    }

    const novaProposta = await prisma.proposta.create({
      data: { formPagamento: formaPagamento || 'pix',
        razaoSocial: razaoSocial || null,
        cnpj: cnpj || null,
        nomeCliente,
        emailCliente,
        telefoneCliente: telefoneCliente || null,
        empresaCliente: empresaCliente || null,
        prazo: prazo || null,
        status: status || 'Rascunho',
        validade: parseInt(validade, 10) || 30,
        observacoes: observacoes || null,
        chavePix: chavePix || null,
        parcelas: parcelas ? String(parcelas) :'1x',
        subtotal: Number(subtotal) || 0,
        imposto: Number(imposto) || 0,
        desconto: Number(desconto) || 0,
        total: Number(total) || 0,
        servicos: {
          create: servicos.map((s) => ({
            nome: s.name,
            quantidade: Number(s.qty) || 1,
            preco: Number(s.price) || 0
          }))
        }
      },
      include: {
        servicos: true
      }
    });

    return res.status(201).json({message: 'Proposta salva com sucesso!',data: novaProposta}); 
  } catch (error) {
    console.error('Erro ao salvar proposta:', error);
    return res.status(500).json({ error: 'Erro interno no servidor ao salvar proposta.' });
  }
});

// Rota para listar todas as propostas salvas
app.get('/api/propostas', async (req, res) => {
  try {
    const propostas = await prisma.proposta.findMany({
      include: { 
        servicos: true 
      },
    
    });
    return res.json(propostas);
  } catch (error) {
    console.error('Erro ao buscar propostas:', error);
    return res.status(500).json({ error: 'Erro ao buscar propostas.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT} | SUPABASE_URL: ${process.env.SUPABASE_URL}`);
});
