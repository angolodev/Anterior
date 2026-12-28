let clientes = [];
let qrImagemManual = false;

window.onload = function() {
  const hoje = new Date();
  document.getElementById('viewIssueDate').innerText = hoje.toLocaleDateString('pt-BR');
  atualizarBoleto();
};

// 1. Leitura do CSV de Clientes (Suporta UTF-8 e Excel Windows)
function carregarCSV(input) {
  const file = input.files && input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(event) {
    let texto = event.target.result;
    if (texto.includes('\uFFFD')) {
      const readerAnsi = new FileReader();
      readerAnsi.onload = function(e2) {
        processarTextoCSV(e2.target.result);
      };
      readerAnsi.readAsText(file, 'ISO-8859-1');
      return;
    }
    processarTextoCSV(texto);
  };
  reader.readAsText(file, 'UTF-8');
}

function parseLinhaCSV(linha, sep) {
  const res = [];
  let cur = '';
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '"') {
      aspas = !aspas;
    } else if (ch === sep && !aspas) {
      res.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  res.push(cur.trim());
  return res;
}

function processarTextoCSV(textoBruto) {
  const texto = textoBruto.replace(/^\uFEFF/, '');
  const linhas = texto.split(/\r?\n/).filter(l => l.trim() !== '');
  if (linhas.length < 2) {
    alert('Arquivo CSV vazio ou inválido.');
    return;
  }

  const sep = linhas[0].includes(';') ? ';' : ',';
  clientes = [];

  for (let i = 1; i < linhas.length; i++) {
    const cols = parseLinhaCSV(linhas[i], sep);
    // Colunas: 0=Código | 1=Cliente | 2=CPF/CNPJ | 3=Telefone | 4=Endereço
    const nome = cols[1] || cols[0] || '';
    const doc  = cols[2] || '';
    const end  = cols[4] || '';

    if (nome) {
      clientes.push({ nome, doc, end });
    }
  }

  clientes.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  popularSelectClientes(clientes);

  const statusEl = document.getElementById('statusCsv');
  if (statusEl) statusEl.innerText = `✓ ${clientes.length} clientes carregados!`;
}

function popularSelectClientes(lista) {
  const select = document.getElementById('clientSelect');
  select.innerHTML = `<option value="">-- Selecione um cliente (${lista.length}) --</option>`;
  lista.forEach((cli, index) => {
    const opt = document.createElement('option');
    opt.value = index;
    opt.textContent = cli.nome;
    select.appendChild(opt);
  });
}

function filtrarClientes() {
  const termo = document.getElementById('clientSearch').value.toLowerCase();
  const filtrados = clientes.filter(c =>
    c.nome.toLowerCase().includes(termo) || c.doc.toLowerCase().includes(termo)
  );
  popularSelectClientes(filtrados);
}

function selecionarCliente() {
  const select = document.getElementById('clientSelect');
  const nomeSelecionado = select.options[select.selectedIndex]?.text;
  const cli = clientes.find(c => c.nome === nomeSelecionado);
  if (!cli) return;

  document.getElementById('payerName').value = cli.nome;
  document.getElementById('payerDoc').value = cli.doc;
  document.getElementById('payerAddress').value = cli.end;
  atualizarBoleto();
}

function limparCliente() {
  document.getElementById('clientSearch').value = '';
  document.getElementById('clientSelect').value = '';
  document.getElementById('payerName').value = '';
  document.getElementById('payerDoc').value = '';
  document.getElementById('payerAddress').value = '';
  document.getElementById('amount').value = '';
  document.getElementById('description').value = '';
  document.getElementById('bankPixCode').value = '';
  qrImagemManual = false;
  if (clientes.length > 0) popularSelectClientes(clientes);
  atualizarBoleto();
}

// 2. Upload de Logotipo e QR Code Manual
function carregarImagem(input, imgId) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = document.getElementById(imgId);
    img.src = e.target.result;
    img.style.display = 'block';
  };
  reader.readAsDataURL(file);
}

function carregarQrManual(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    qrImagemManual = true;
    const qrImg = document.getElementById('qrImage');
    qrImg.src = e.target.result;
    qrImg.style.display = 'block';
    document.getElementById('qrPlaceholder').style.display = 'none';
  };
  reader.readAsDataURL(file);
}

// 3. Gerador de Código Pix Copia e Cola + Leitor de Valor
function formatarCampoEMV(id, valor) {
  return `${id}${valor.length.toString().padStart(2, '0')}${valor}`;
}

function calcularCRC16(payload) {
  let crc = 0xFFFF;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = ((crc & 0x8000) !== 0) ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
  }
  return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}

function removerAcentos(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 ]/g, '');
}

function montarPayloadPix(chave, nomeRecebedor, cidade, valor, txid = 'GOSTINHO') {
  const gui = formatarCampoEMV('00', 'br.gov.bcb.pix');
  const key = formatarCampoEMV('01', chave.trim());
  const merchantAccount = formatarCampoEMV('26', gui + key);

  let payload = formatarCampoEMV('00', '01') +
                merchantAccount +
                formatarCampoEMV('52', '0000') +
                formatarCampoEMV('53', '986');

  if (valor && valor > 0) {
    payload += formatarCampoEMV('54', valor.toFixed(2));
  }

  const nomeLimpo = removerAcentos(nomeRecebedor || 'RECEBEDOR').substring(0, 25) || 'RECEBEDOR';
  const cidadeLimpa = removerAcentos(cidade || 'CIDADE').substring(0, 15) || 'CIDADE';

  payload += formatarCampoEMV('58', 'BR') +
             formatarCampoEMV('59', nomeLimpo) +
             formatarCampoEMV('60', cidadeLimpa) +
             formatarCampoEMV('62', formatarCampoEMV('05', txid)) +
             '6304';

  return payload + calcularCRC16(payload);
}

function gerarPixAutomatico() {
  const chave = document.getElementById('pixKey').value.trim();
  const nome = document.getElementById('merchantName').value.trim();
  const cidade = document.getElementById('merchantCity').value.trim();
  const valor = parseFloat(document.getElementById('amount').value) || 0;

  if (chave) {
    qrImagemManual = false;
    const brCode = montarPayloadPix(chave, nome, cidade, valor);
    document.getElementById('bankPixCode').value = brCode;
  }
  atualizarBoleto();
}

function extrairValorPix(payload) {
  let i = 0;
  while (i < payload.length - 4) {
    const id = payload.substring(i, i + 2);
    const len = parseInt(payload.substring(i + 2, i + 4), 10);
    if (isNaN(len)) break;
    const val = payload.substring(i + 4, i + 4 + len);
    if (id === '54') return parseFloat(val);
    i += 4 + len;
  }
  return null;
}

function processarPixManual() {
  const codigo = document.getElementById('bankPixCode').value.trim();
  qrImagemManual = false;
  if (codigo) {
    const valorExtraido = extrairValorPix(codigo);
    if (valorExtraido !== null && !isNaN(valorExtraido)) {
      document.getElementById('amount').value = valorExtraido.toFixed(2);
    }
  }
  atualizarBoleto();
}

// 4. Atualização Visual da Cobrança e QR Code
function atualizarBoleto() {
  const pixKey = document.getElementById('pixKey').value.trim();
  const merchantName = document.getElementById('merchantName').value.trim();
  const merchantDoc = document.getElementById('merchantDoc').value.trim();
  const amount = parseFloat(document.getElementById('amount').value) || 0;
  const dueDate = document.getElementById('dueDate').value;
  const payerName = document.getElementById('payerName').value.trim();
  const payerDoc = document.getElementById('payerDoc').value.trim();
  const payerAddress = document.getElementById('payerAddress').value.trim();
  const description = document.getElementById('description').value.trim();
  const pixCode = document.getElementById('bankPixCode').value.trim();

  document.getElementById('viewMerchant').innerText = merchantName || 'Nome do Recebedor';
  document.getElementById('viewMerchantDoc').innerText = merchantDoc || '-';
  document.getElementById('viewPixKey').innerText = pixKey || '-';
  document.getElementById('viewAmount').innerText = amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  if (dueDate) {
    const p = dueDate.split('-');
    document.getElementById('viewDueDate').innerText = `${p[2]}/${p[1]}/${p[0]}`;
  } else {
    document.getElementById('viewDueDate').innerText = '--/--/----';
  }

  document.getElementById('viewDescription').innerText = description || 'Pagamento referente a produtos/serviços.';
  document.getElementById('viewPayerName').innerText = payerName || 'Nome do Cliente';
  document.getElementById('viewPayerDoc').innerText = payerDoc ? ` — CPF/CNPJ: ${payerDoc}` : '';
  document.getElementById('viewPayerAddress').innerText = payerAddress || '';

  // Atualiza Copia e Cola e desenha o QR Code
  document.getElementById('viewPayload').innerText = pixCode || 'Cole o código Pix Copia e Cola do seu banco no formulário...';

    if (!qrImagemManual) {
    const qrImg = document.getElementById('qrImage');
    const qrPlaceholder = document.getElementById('qrPlaceholder');

    if (pixCode) {
      if (typeof QRious !== 'undefined') {
        const qr = new QRious({ value: pixCode, size: 150, level: 'M' });
        qrImg.src = qr.toDataURL();
      } else {
        qrImg.src = `https://qrserver.com{encodeURIComponent(pixCode)}`;
      }
      qrImg.style.display = 'block';
      qrPlaceholder.style.display = 'none';
    } else {
      qrImg.style.display = 'none';
      qrPlaceholder.style.display = 'block';
    }
  }
}
