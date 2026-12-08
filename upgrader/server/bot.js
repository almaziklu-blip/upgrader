import { Telegraf, Markup } from 'telegraf';
import { validatePreCheckout, processSuccessfulPayment } from './payments.js';
import { pool } from './db.js';

export function createBot({ token, appUrl }) {
  const bot = new Telegraf(token);

  bot.start(async (ctx) => {
    const keyboard = Markup.inlineKeyboard([[Markup.button.webApp('Открыть UPGRADER', appUrl)]]);
    await ctx.reply(
      'Добро пожаловать в UPGRADER! Здесь можно собирать 11 обычных подарков, играть в четыре режима и следить за прогрессом. Все игровые улучшения детерминированы — платных случайных выпадений нет.',
      keyboard,
    );
  });

  bot.command('app', async (ctx) => {
    await ctx.reply('Открывай приложение:', Markup.inlineKeyboard([[Markup.button.webApp('Запустить UPGRADER', appUrl)]]));
  });

  bot.command('id', async (ctx) => {
    await ctx.reply(`Твой Telegram ID: ${ctx.from.id}`);
  });

  bot.command('terms', async (ctx) => {
    await ctx.reply(
      'UPGRADER продаёт только цифровые товары внутри Telegram за Telegram Stars (XTR). Состав каждого набора и цена указаны до оплаты. Случайных платных выпадений, ставок и NFT нет. Предметы являются внутренними предметами приложения и не обещают вывод, обмен или передачу. Платёж считается успешным только после подтверждения Telegram; сведения о заказе сохраняются в приложении. По вопросам оплаты напиши /support.',
    );
  });

  bot.command('support', async (ctx) => {
    await ctx.reply('Поддержка UPGRADER: напиши администратору бота и укажи ID заказа из раздела «Магазин → История». Не отправляй никому коды входа или пароли.');
  });

  bot.on('pre_checkout_query', async (ctx) => {
    try {
      const result = await validatePreCheckout(ctx.update.pre_checkout_query);
      await ctx.answerPreCheckoutQuery(result.ok, result.ok ? undefined : result.message);
    } catch (error) {
      console.error('Pre-checkout validation failed:', error.message);
      await ctx.answerPreCheckoutQuery(false, 'Не удалось проверить заказ. Создай новый счёт.');
    }
  });

  bot.on('message', async (ctx, next) => {
    const payment = ctx.message?.successful_payment;
    if (!payment) return next();
    try {
      const result = await processSuccessfulPayment(payment, ctx.from, bot);
      if (result === 'accepted') {
        await ctx.reply('Платёж подтверждён Telegram. Предметы добавлены в твою коллекцию UPGRADER.');
      } else if (result === 'refunded') {
        await ctx.reply('Платёж не прошёл проверку заказа. Запущен возврат Stars. Проверь историю платежей в Telegram.');
      } else if (result === 'duplicate_update') {
        console.warn('Repeated successful_payment update ignored:', payment.telegram_payment_charge_id);
      } else {
        await ctx.reply('Платёж получен, но не был зачислен из-за проверки заказа. Обратись в поддержку и укажи платёж в истории Telegram.');
      }
    } catch (error) {
      console.error('Successful payment handler failed:', error);
      await ctx.reply('Не удалось автоматически обработать подтверждение платежа. Платёж не считается зачисленным; обратись в поддержку.');
    }
  });

  bot.catch((error) => console.error('Telegram bot error:', error));
  return bot;
}

export async function markWebhook(bot, appUrl, secret) {
  const webhookUrl = `${appUrl.replace(/\/$/, '')}/telegram/webhook`;
  await bot.telegram.setWebhook(webhookUrl, {
    secret_token: secret,
    allowed_updates: ['message', 'pre_checkout_query'],
    drop_pending_updates: false,
  });
  await bot.telegram.callApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'UPGRADER',
      web_app: { url: appUrl },
    },
  });
}

export async function clearWebhookForPolling(bot) {
  await bot.telegram.deleteWebhook({ drop_pending_updates: false });
}

export async function telegramDbHealth() {
  await pool.query('SELECT 1');
}
