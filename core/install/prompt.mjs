import readline from 'node:readline';

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function parseNumbers(answer) {
  return answer
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => Number(token))
    .filter((value) => Number.isInteger(value));
}

export function createPrompt({ interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) } = {}) {
  const prompt = {
    interactive,

    line(text = '') {
      console.log(text);
    },

    step(number, total, title) {
      console.log(`\nStep ${number}/${total}: ${title}`);
      console.log('-'.repeat(Math.min(48, Math.max(12, title.length + 12))));
    },

    info(text = '') {
      console.log(`  ${text}`);
    },

    success(text) {
      console.log(`  OK  ${text}`);
    },

    warn(text) {
      console.log(`  !   ${text}`);
    },

    fail(text) {
      console.log(`  x   ${text}`);
    },

    review(lines) {
      for (const line of lines) console.log(`  ${line}`);
    },

    async text({ message, defaultValue = '', validate }) {
      if (!interactive) throw new Error('Interactive input required');
      for (;;) {
        const answer = await ask(`${message}${defaultValue ? ` [${defaultValue}]` : ''}: `);
        const value = answer.trim() || defaultValue;
        const error = validate ? validate(value) : null;
        if (!error) return value;
        prompt.fail(error);
      }
    },

    async confirm({ message, defaultValue = true }) {
      if (!interactive) throw new Error('Interactive input required');
      for (;;) {
        const answer = await ask(`${message} (y/n)${defaultValue ? ' [y]' : ' [n]'}: `);
        const value = answer.trim().toLowerCase();
        if (!value) return Boolean(defaultValue);
        if (value === 'y' || value === 'yes') return true;
        if (value === 'n' || value === 'no') return false;
        prompt.fail('Enter y or n.');
      }
    },

    async multiSelect({ message, options, initial = [] }) {
      if (!interactive) throw new Error('Interactive input required');
      const locked = new Set(options.filter((option) => option.locked).map((option) => option.id));
      const selected = new Set([...initial, ...locked]);
      for (;;) {
        console.log(`\n${message}`);
        options.forEach((option, index) => {
          const checked = selected.has(option.id) ? '[x]' : '[ ]';
          const status = option.status ? ` — ${option.status}` : '';
          const description = option.description ? ` — ${option.description}` : '';
          const lock = option.locked ? ' (locked)' : '';
          console.log(`  ${String(index + 1).padStart(2)}. ${checked} ${option.label}${lock}${description}${status}`);
        });
        console.log('  Toggle numbers (comma-separated), a=all, n=none, Enter=confirm, q=cancel.');
        const answer = (await ask('  Selection: ')).trim().toLowerCase();
        if (!answer) return options.filter((option) => selected.has(option.id)).map((option) => option.id);
        if (answer === 'q') throw new Error('Installation cancelled');
        if (answer === 'a') {
          for (const option of options) selected.add(option.id);
          continue;
        }
        if (answer === 'n') {
          selected.clear();
          for (const id of locked) selected.add(id);
          continue;
        }
        const numbers = parseNumbers(answer);
        if (numbers.length === 0) {
          prompt.warn('Enter numbers separated by commas, a, n, or Enter.');
          continue;
        }
        for (const number of numbers) {
          const index = number - 1;
          const option = options[index];
          if (!option) {
            prompt.warn(`No option ${number}.`);
            continue;
          }
          if (option.locked) {
            prompt.warn(`${option.label} is locked.`);
            continue;
          }
          if (selected.has(option.id)) selected.delete(option.id);
          else selected.add(option.id);
        }
      }
    }
  };

  return prompt;
}
