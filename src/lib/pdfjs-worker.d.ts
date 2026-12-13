// O worker do pdf.js não traz tipos; o app só repassa o módulo para o pdf.js rodar sem worker separado.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
