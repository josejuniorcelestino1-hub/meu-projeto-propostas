require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@prisma/client');
const { MercadoPagoConfig, Payment, Preference } = require('mercadopago');

const app = express();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

function getMercadoPagoClient() {
  const token = (process.env.MP_ACCESS_TOKEN || '').trim();
  if (!token) {
    return null;
  }
  return new MercadoPagoConfig({ accessToken: token });
}

app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'API de propostas no ar' });
});

app.post('/api/propostas', async (req, res) => {
  try {
    const {
      razaoSocial,
      cnpj,
      nomeCliente,
      emailCliente,
      cpfCnpjCliente,
      telefoneCliente,
      empresaCliente,
      cepCliente,
      ruaCliente,
      numeroCliente,
      bairroCliente,
      cidadeCliente,
      estadoCliente,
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
      servicos = [],
    } = req.body;

    if (!nomeCliente || !emailCliente) {
      return res.status(400).json({ error: 'Nome e Email do cliente são obrigatórios.' });
    }

    const metodo = formaPagamento || 'pix';
    const valorTotal = Number(total) || 0;

    if (valorTotal <= 0) {
      return res.status(400).json({ error: 'O total da proposta deve ser maior que zero.' });
    }

    const useMock = process.env.MP_MOCK_PAYMENT === 'true';
    const mpClient = getMercadoPagoClient();

    if (!useMock && !mpClient) {
      return res.status(500).json({ error: 'MP_ACCESS_TOKEN não configurado no .env.' });
    }

    let pagamento = null;

    if (useMock) {
      pagamento =
        metodo === 'boleto'
          ? {
              tipo: 'boleto',
              id: `mock-bol-${Date.now()}`,
              status: 'pending',
              linhaDigitavel: '00000.00000 00000.000000 00000.000000 0 00000000000000',
              linkBoletoPdf: null,
            }
          : metodo === 'pix'
            ? {
                tipo: 'pix',
                id: `mock-pix-${Date.now()}`,
                status: 'pending',
                qrCodeBase64: null,
                copiaECola: '000201010212MOCKPIXTESTE',
              }
            : {
                tipo: 'checkout',
                id: `mock-pref-${Date.now()}`,
                status: 'pending',
                linkPagamento: 'http://localhost:3000/mock-checkout',
              };
    } else if (metodo === 'pix') {
      const paymentApi = new Payment(mpClient);
      const mpResult = await paymentApi.create({
        body: {
          transaction_amount: Number(valorTotal.toFixed(2)),
          description: `Proposta - ${nomeCliente}`,
          payment_method_id: 'pix',
          payer: {
            email: emailCliente,
            first_name: nomeCliente.split(' ')[0],
          },
        },
      });

      const txData = mpResult.point_of_interaction?.transaction_data || {};
      pagamento = {
        tipo: 'pix',
        id: String(mpResult.id),
        status: mpResult.status || 'pending',
        qrCodeBase64: txData.qr_code_base64 || null,
        copiaECola: txData.qr_code || null,
      };
    } else if (metodo === 'boleto') {
      const docLimpo = (cpfCnpjCliente || '').replace(/\D/g, '');
      const cepLimpo = (cepCliente || '').replace(/\D/g, '');

      if (!docLimpo || !cepLimpo || !ruaCliente) {
        return res.status(400).json({
          error: 'Para gerar boleto, informe CPF/CNPJ, CEP e Rua do cliente.',
        });
      }

      const partesNome = nomeCliente.trim().split(/\s+/);
      const paymentApi = new Payment(mpClient);
      const mpResult = await paymentApi.create({
        body: {
          transaction_amount: Number(valorTotal.toFixed(2)),
          description: `Proposta - ${nomeCliente}`,
          payment_method_id: 'bolbradesco',
          payer: {
            email: emailCliente,
            first_name: partesNome[0],
            last_name: partesNome.slice(1).join(' ') || 'Cliente',
            identification: {
              type: docLimpo.length > 11 ? 'CNPJ' : 'CPF',
              number: docLimpo,
            },
            address: {
              zip_code: cepLimpo,
              street_name: ruaCliente,
              street_number: numeroCliente || 'S/N',
              neighborhood: bairroCliente || 'Centro',
              city: cidadeCliente || 'Cidade',
              federal_unit: (estadoCliente || 'PE').toUpperCase(),
            },
          },
        },
      });

      pagamento = {
        tipo: 'boleto',
        id: String(mpResult.id),
        status: mpResult.status || 'pending',
        linhaDigitavel: mpResult.barcode?.content || null,
        linkBoletoPdf: mpResult.transaction_details?.external_resource_url || null,
      };
    } else {
      const maxParcelas = parseInt(parcelas, 10) || 1;
      const preferenceApi = new Preference(mpClient);
      const prefResult = await preferenceApi.create({
        body: {
          items: [
            {
              title: `Proposta de Serviços - ${nomeCliente}`,
              quantity: 1,
              unit_price: Number(valorTotal.toFixed(2)),
            },
          ],
          payer: {
            email: emailCliente,
          },
          payment_methods: {
            installments: maxParcelas,
          },
        },
      });

      pagamento = {
        tipo: 'checkout',
        id: String(prefResult.id),
        status: 'pending',
        linkPagamento: prefResult.init_point,
      };
    }

    const novaProposta = await prisma.proposta.create({
      data: {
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
        formPagamento: metodo,
        parcelas: parcelas ? String(parcelas) : '1x',
        subtotal: Number(subtotal) || 0,
        imposto: Number(imposto) || 0,
        desconto: Number(desconto) || 0,
        total: valorTotal,
        pagamentoTipo: pagamento.tipo,
        pagamentoId: pagamento.id,
        pagamentoStatus: pagamento.status,
        qrCodeBase64: pagamento.qrCodeBase64 || null,
        pixCopiaCola: pagamento.copiaECola || null,
        linhaDigitavel: pagamento.linhaDigitavel || null,
        linkBoleto: pagamento.linkBoletoPdf || null,
        linkCheckout: pagamento.linkPagamento || null,
        servicos: {
          create: servicos.map((s) => ({
            nome: s.name,
            quantidade: Number(s.qty) || 1,
            preco: Number(s.price) || 0,
          })),
        },
      },
      include: {
        servicos: true,
      },
    });

    return res.status(201).json({
      message: 'Proposta salva e cobrança gerada com sucesso!',
      data: novaProposta,
      pagamento,
    });
  } catch (error) {
    console.error('Erro ao processar proposta/pagamento:', error);
    if (error?.status === 401 || error?.cause?.status === 401) {
      return res.status(401).json({
        error: 'Falha de autenticação no Mercado Pago (token inválido ou não autorizado para este ambiente).',
      });
    }
    return res.status(500).json({ error: 'Erro interno no servidor ao processar proposta.' });
  }
});

app.get('/api/propostas', async (req, res) => {
  try {
    const propostas = await prisma.proposta.findMany({
      include: {
        servicos: true,
      },
      orderBy: {
        createdAt: 'desc',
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
  console.log(`Servidor rodando na porta ${PORT}`);
});
