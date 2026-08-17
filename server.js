const express = require('express');
const axios = require('axios');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static('public'));

// Em produção, utilize um banco de dados (ex: MongoDB/PostgreSQL)
const transactions = {};

const SIGILOPAY_PUBLIC_KEY = process.env.SIGILOPAY_PUBLIC_KEY || 'SUA_CHAVE_PUBLICA';
const SIGILOPAY_SECRET_KEY = process.env.SIGILOPAY_SECRET_KEY || 'SUA_CHAVE_SECRETA';
const DOMAIN_URL = process.env.DOMAIN_URL || 'http://localhost:3000';

// 1. Criar Cobrança Pix via SigiloPay
app.post('/api/create-payment', async (req, res) => {
  const { name, email, phone, document } = req.body;
  const identifier = 'tx_' + Date.now();

  // Tratamento de segurança para garanta que documento e telefone tenham somente dígitos
  const cleanDocument = document ? document.replace(/\D/g, '') : '11144477735';
  const cleanPhone = phone ? phone.replace(/\D/g, '') : '11999999999';

  try {
    const payload = {
      identifier: identifier,
      amount: 13.80, // Valor em Reais
      client: {
        name: name || 'Cliente Taxa Segura',
        email: email || 'cliente@email.com',
        phone: cleanPhone,
        document: cleanDocument
      },
      callbackUrl: `${DOMAIN_URL}/api/webhook/sigilopay`
    };

    const response = await axios.post(
      'https://app.sigilopay.com.br/api/v1/gateway/pix/receive',
      payload,
      {
        headers: {
          'Content-Type': 'application/json',
          'x-public-key': SIGILOPAY_PUBLIC_KEY,
          'x-secret-key': SIGILOPAY_SECRET_KEY
        }
      }
    );

    const data = response.data;

    // Registra a transação localmente como pendente
    transactions[identifier] = {
      id: identifier,
      sigiloTransactionId: data.transactionId,
      status: data.status || 'PENDING',
      amount: 13.80,
      refundStatus: 'Solicitado',
      email: payload.client.email
    };

    const pixCode = data.pix.code;
    const qrCodeImageUrl = data.pix.image || `https://chart.googleapis.com/chart?cht=qr&chs=250x250&chl=${encodeURIComponent(pixCode)}`;

    res.json({
      success: true,
      transactionId: identifier,
      qrCode: pixCode,
      qrCodeImage: qrCodeImageUrl
    });

  } catch (error) {
    console.error('Erro SigiloPay:', error.response ? error.response.data : error.message);
    res.status(500).json({
      success: false,
      message: 'Erro ao gerar o pagamento na SigiloPay.',
      details: error.response ? error.response.data : null
    });
  }
});

// 2. Webhook da SigiloPay (Confirmação Real de Pagamento)
app.post('/api/webhook/sigilopay', (req, res) => {
  const { event, transaction } = req.body;

  if (transaction && transaction.identifier) {
    const localTx = transactions[transaction.identifier];

    if (localTx) {
      if (event === 'TRANSACTION_PAID') {
        localTx.status = 'PAID';
        localTx.refundStatus = 'Processando';
      } else if (event === 'TRANSACTION_REFUNDED') {
        localTx.refundStatus = 'Concluído';
      } else if (event === 'TRANSACTION_CANCELED') {
        localTx.status = 'CANCELED';
      }
    }
  }

  res.status(200).send('OK');
});

// 3. Checar Status do Pagamento (Polling do Frontend)
app.get('/api/check-status/:id', (req, res) => {
  const tx = transactions[req.params.id];
  
  if (!tx) {
    return res.status(404).json({ success: false, message: 'Transação não encontrada.' });
  }

  res.json({
    status: tx.status,
    refundStatus: tx.refundStatus,
    paid: tx.status === 'PAID'
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));