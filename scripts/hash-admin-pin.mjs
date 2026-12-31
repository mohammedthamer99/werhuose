import { Algorithm, hash } from "@node-rs/argon2";

function readHiddenPin(label) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) {
      reject(new Error("شغّل السكربت من طرفية تفاعلية."));
      return;
    }

    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };

    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("تم الإلغاء."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\u0008") {
          value = value.slice(0, -1);
          continue;
        }
        if (/^\d$/.test(char) && value.length < 6) {
          value += char;
        }
      }
    };

    stdin.on("data", onData);
  });
}

async function main() {
  const pin = await readHiddenPin("أدخل رمز PIN (6 أرقام): ");
  if (!/^\d{6}$/.test(pin)) {
    console.error("يجب أن يتكون الرمز من 6 أرقام بالضبط.");
    process.exitCode = 1;
    return;
  }

  const confirmation = await readHiddenPin("أعد إدخال الرمز للتأكيد: ");
  if (pin !== confirmation) {
    console.error("الرمزان غير متطابقين.");
    process.exitCode = 1;
    return;
  }

  const pinHash = await hash(pin, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  console.log("\nضع القيمة التالية في متغير البيئة ADMIN_PIN_HASH على الخادم فقط:");
  console.log(pinHash);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "تعذر إنشاء الرمز.");
  process.exitCode = 1;
});
