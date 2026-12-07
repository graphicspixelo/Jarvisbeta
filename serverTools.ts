import { Type, type FunctionDeclaration } from '@google/genai';

export interface WeatherResult {
  location: string;
  country: string;
  temperatureC: number;
  temperatureF: number;
  feelsLikeC: number;
  feelsLikeF: number;
  humidity: number;
  windKph: number;
  windMph: number;
  condition: string;
  highC: number;
  lowC: number;
  highF: number;
  lowF: number;
  observedAt: string;
}

export interface CalculationResult {
  expression: string;
  result: string;
  numericValue?: number;
}

export interface WorldTimeResult {
  location: string;
  timezone: string;
  time: string;
  date: string;
  offsetLabel: string;
}

export const JARVIS_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'set_timer',
    description:
      'Start a countdown timer for the user. Use whenever the user asks to set, start, or create a timer or Pomodoro countdown.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        durationSeconds: {
          type: Type.NUMBER,
          description: 'Total timer duration in seconds (must be between 1 and 86400).',
        },
        label: {
          type: Type.STRING,
          description: 'Short label for the timer, e.g. "Pasta", "Focus session", "Tea".',
        },
      },
      required: ['durationSeconds'],
    },
  },
  {
    name: 'manage_timer',
    description: 'Pause, resume, cancel, or clear active timers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: "pause", "resume", "cancel", "cancel_all", "dismiss_ringing".',
        },
        label: {
          type: Type.STRING,
          description: 'Optional timer label to target when multiple timers exist.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_alarm',
    description: 'Set a daily or one-time alarm at a specific local clock time.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        time24: {
          type: Type.STRING,
          description: 'Local alarm time in 24-hour HH:MM format, e.g. "07:30" or "21:15".',
        },
        label: {
          type: Type.STRING,
          description: 'Short label for the alarm, e.g. "Morning briefing", "Meeting".',
        },
      },
      required: ['time24'],
    },
  },
  {
    name: 'cancel_alarm',
    description: 'Cancel or remove a scheduled alarm.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: {
          type: Type.STRING,
          description: 'Optional alarm label or HH:MM time to remove.',
        },
        all: {
          type: Type.BOOLEAN,
          description: 'Set true to cancel all alarms.',
        },
      },
    },
  },
  {
    name: 'control_stopwatch',
    description: 'Control the precision stopwatch (start, pause, lap, or reset).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: "start", "pause", "lap", "reset".',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_task',
    description: 'Add, complete, remove, or clear reminders and to-do items.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: "add", "complete", "remove", "clear_completed".',
        },
        text: {
          type: Type.STRING,
          description: 'Task or reminder text to add, match for completion, or remove.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'add_note',
    description: 'Save a quick note or engineering log entry in the user workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Optional brief title for the note.',
        },
        content: {
          type: Type.STRING,
          description: 'The body content of the note to store.',
        },
      },
      required: ['content'],
    },
  },
  {
    name: 'get_weather',
    description:
      'Fetch live real-time weather conditions, temperature, humidity, wind, and daily high/low for any city or place.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {
          type: Type.STRING,
          description: 'City or place name, e.g. "Malibu", "London", "Tokyo", "New York".',
        },
      },
      required: ['location'],
    },
  },
  {
    name: 'calculate',
    description:
      'Evaluate a mathematical expression accurately. Supports +, -, *, /, ^, %, parentheses, pi, e, sqrt, abs, sin, cos, tan, log, ln, round, floor, ceil, min, max.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        expression: {
          type: Type.STRING,
          description: 'Mathematical expression, e.g. "(245 * 18.5) + sqrt(144)" or "2^16".',
        },
      },
      required: ['expression'],
    },
  },
  {
    name: 'convert_units',
    description:
      'Convert numeric values between length, mass, temperature, speed, volume, data storage, time, energy, or pressure units.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        value: {
          type: Type.NUMBER,
          description: 'Numeric value to convert.',
        },
        fromUnit: {
          type: Type.STRING,
          description: 'Source unit, e.g. "miles", "km", "lb", "kg", "f", "c", "mph", "kph", "gb", "mb", "lightyears", "psi", "bar".',
        },
        toUnit: {
          type: Type.STRING,
          description: 'Target unit.',
        },
      },
      required: ['value', 'fromUnit', 'toUnit'],
    },
  },
  {
    name: 'get_world_time',
    description: 'Get the exact current local time and date in any major city or timezone around the world.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {
          type: Type.STRING,
          description: 'City, country, or IANA timezone, e.g. "Tokyo", "London", "Malibu", "New York", "Europe/Paris".',
        },
      },
      required: ['location'],
    },
  },
  {
    name: 'control_interface',
    description:
      'Control the J.A.R.V.I.S. interface, Arc Reactor core color/mode, ambient workshop hum, panels, camera scanner, or clipboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reactorTheme: {
          type: Type.STRING,
          description: 'Reactor glow color theme: "crimson" (default red), "overdrive" (intense red-gold), "gold" (amber gold), "cobalt" (blue arc), or "stealth" (dim deep ruby).',
        },
        ambientHum: {
          type: Type.BOOLEAN,
          description: 'Turn subtle low-frequency Arc Reactor ambient focus hum on or off.',
        },
        muteOutput: {
          type: Type.BOOLEAN,
          description: 'Mute or unmute spoken voice replies.',
        },
        openTab: {
          type: Type.STRING,
          description: 'Switch right panel tab: "transcript", "tools", or "voice".',
        },
        focusStage: {
          type: Type.BOOLEAN,
          description: 'True to hide the side panel for cinema reactor view; false to show the side panel.',
        },
        clearTranscript: {
          type: Type.BOOLEAN,
          description: 'True to clear the conversation transcript.',
        },
        openCamera: {
          type: Type.BOOLEAN,
          description: 'True to open the visual camera scanner so the user can show something to J.A.R.V.I.S.',
        },
        handTracking: {
          type: Type.BOOLEAN,
          description:
            'Turn webcam holographic hand gesture tracking on or off so the user can move, tilt, zoom, and spin the Arc Reactor with their hand.',
        },
        copyText: {
          type: Type.STRING,
          description: 'Optional text snippet to copy directly to the user clipboard.',
        },
      },
    },
  },
  {
    name: 'roll_or_flip',
    description: 'Flip a coin, roll dice, or generate a truly random integer within a range.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'One of: "coin", "dice", "random".',
        },
        sides: {
          type: Type.NUMBER,
          description: 'Number of sides for dice (default 6, max 1000).',
        },
        count: {
          type: Type.NUMBER,
          description: 'Number of dice or coins (default 1, max 20).',
        },
        min: {
          type: Type.NUMBER,
          description: 'Minimum integer for mode "random" (default 1).',
        },
        max: {
          type: Type.NUMBER,
          description: 'Maximum integer for mode "random" (default 100).',
        },
      },
      required: ['mode'],
    },
  },
];

// --- Safe recursive-descent math parser (zero eval / Function) ---

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
  c: 299792458,
  g: 9.80665,
};

const MATH_FUNCS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  sind: (x) => Math.sin((x * Math.PI) / 180),
  cosd: (x) => Math.cos((x * Math.PI) / 180),
  tand: (x) => Math.tan((x * Math.PI) / 180),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  log: (x) => Math.log10(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  ln: (x) => Math.log(x),
  exp: (x) => Math.exp(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  pow: (a, b) => Math.pow(a, b),
};

function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  const s = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/,/g, (m, offset, str) => {
      // Keep comma if inside function arg, strip thousands separator like 1,000
      const prev = str[offset - 1];
      const next = str[offset + 1];
      if (/\d/.test(prev || '') && /\d/.test(next || '') && /\d{3}/.test(str.slice(offset + 1, offset + 4))) {
        return '';
      }
      return m;
    });

  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = '';
      while (i < s.length && /[\d.]/.test(s[i])) {
        numStr += s[i++];
      }
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        const next = s[i + 1];
        if (next && /[\d+-]/.test(next)) {
          numStr += s[i++];
          if (s[i] === '+' || s[i] === '-') numStr += s[i++];
          while (i < s.length && /\d/.test(s[i])) numStr += s[i++];
        }
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'num', value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if (ch === '*' && s[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^' });
      i += 2;
      continue;
    }
    if ('+-*/^%!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}"`);
  }
  return tokens;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error('Factorial requires an integer between 0 and 170.');
  }
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

export function evaluateMathExpression(expression: string): CalculationResult {
  const cleaned = expression.trim();
  if (!cleaned || cleaned.length > 200) {
    throw new Error('Expression must be between 1 and 200 characters.');
  }

  const tokens = tokenizeMath(cleaned);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseUnary();
    while (true) {
      const p = peek();
      if (p?.type === 'op' && (p.value === '*' || p.value === '/' || p.value === '%')) {
        consume();
        const right = parseUnary();
        if (p.value === '*') left *= right;
        else if (p.value === '/') {
          if (right === 0) throw new Error('Division by zero.');
          left /= right;
        } else {
          left %= right;
        }
      } else if (p?.type === 'paren' && p.value === '(') {
        // Implicit multiplication e.g. 2(3+4)
        left *= parseUnary();
      } else if (p?.type === 'id') {
        // Implicit multiplication e.g. 2pi
        left *= parseUnary();
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    const p = peek();
    if (p?.type === 'op' && (p.value === '+' || p.value === '-')) {
      consume();
      const val = parseUnary();
      return p.value === '-' ? -val : val;
    }
    return parsePower();
  };

  const parsePower = (): number => {
    let base = parsePostfix();
    const p = peek();
    if (p?.type === 'op' && p.value === '^') {
      consume();
      const exp = parseUnary();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parsePostfix = (): number => {
    let val = parsePrimary();
    while (peek()?.type === 'op' && (peek() as { value: string }).value === '!') {
      consume();
      val = factorial(val);
    }
    return val;
  };

  const parsePrimary = (): number => {
    const p = peek();
    if (!p) throw new Error('Unexpected end of expression.');
    if (p.type === 'num') {
      consume();
      return p.value;
    }
    if (p.type === 'id') {
      consume();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        const fn = MATH_FUNCS[p.value];
        if (!fn) throw new Error(`Unknown function "${p.value}".`);
        consume(); // '('
        const args: number[] = [];
        if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
          args.push(parseAddSub());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseAddSub());
          }
        }
        const close = consume();
        if (close?.type !== 'paren' || close.value !== ')') {
          throw new Error('Missing closing parenthesis.');
        }
        return fn(...args);
      }
      if (p.value in MATH_CONSTANTS) {
        return MATH_CONSTANTS[p.value];
      }
      throw new Error(`Unknown symbol "${p.value}".`);
    }
    if (p.type === 'paren' && p.value === '(') {
      consume();
      const val = parseAddSub();
      const close = consume();
      if (close?.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing closing parenthesis.');
      }
      return val;
    }
    throw new Error('Invalid syntax in expression.');
  };

  const numericValue = parseAddSub();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens in expression.');
  }
  if (!Number.isFinite(numericValue)) {
    throw new Error('Result is not a finite number.');
  }

  const formatted =
    Math.abs(numericValue) >= 1e12 || (numericValue !== 0 && Math.abs(numericValue) < 1e-6)
      ? numericValue.toExponential(6).replace(/\.?0+e/, 'e')
      : Number(numericValue.toPrecision(10)).toLocaleString('en-US', {
          maximumFractionDigits: 6,
        });

  return {
    expression: cleaned,
    result: formatted,
    numericValue,
  };
}

// --- Unit Converter ---

interface UnitDef {
  category: string;
  factor: number; // multiplier to base unit
  label: string;
}

const UNIT_TABLE: Record<string, UnitDef> = {
  // Length (base: meter)
  m: { category: 'length', factor: 1, label: 'meters' },
  meter: { category: 'length', factor: 1, label: 'meters' },
  meters: { category: 'length', factor: 1, label: 'meters' },
  metre: { category: 'length', factor: 1, label: 'meters' },
  metres: { category: 'length', factor: 1, label: 'meters' },
  km: { category: 'length', factor: 1000, label: 'kilometers' },
  kilometer: { category: 'length', factor: 1000, label: 'kilometers' },
  kilometers: { category: 'length', factor: 1000, label: 'kilometers' },
  kilometre: { category: 'length', factor: 1000, label: 'kilometers' },
  kilometres: { category: 'length', factor: 1000, label: 'kilometers' },
  cm: { category: 'length', factor: 0.01, label: 'centimeters' },
  centimeter: { category: 'length', factor: 0.01, label: 'centimeters' },
  centimeters: { category: 'length', factor: 0.01, label: 'centimeters' },
  mm: { category: 'length', factor: 0.001, label: 'millimeters' },
  millimeter: { category: 'length', factor: 0.001, label: 'millimeters' },
  millimeters: { category: 'length', factor: 0.001, label: 'millimeters' },
  mi: { category: 'length', factor: 1609.344, label: 'miles' },
  mile: { category: 'length', factor: 1609.344, label: 'miles' },
  miles: { category: 'length', factor: 1609.344, label: 'miles' },
  yd: { category: 'length', factor: 0.9144, label: 'yards' },
  yard: { category: 'length', factor: 0.9144, label: 'yards' },
  yards: { category: 'length', factor: 0.9144, label: 'yards' },
  ft: { category: 'length', factor: 0.3048, label: 'feet' },
  foot: { category: 'length', factor: 0.3048, label: 'feet' },
  feet: { category: 'length', factor: 0.3048, label: 'feet' },
  in: { category: 'length', factor: 0.0254, label: 'inches' },
  inch: { category: 'length', factor: 0.0254, label: 'inches' },
  inches: { category: 'length', factor: 0.0254, label: 'inches' },
  nm: { category: 'length', factor: 1852, label: 'nautical miles' },
  nauticalmile: { category: 'length', factor: 1852, label: 'nautical miles' },
  nauticalmiles: { category: 'length', factor: 1852, label: 'nautical miles' },
  au: { category: 'length', factor: 149597870700, label: 'astronomical units' },
  ly: { category: 'length', factor: 9.4607304725808e15, label: 'light-years' },
  lightyear: { category: 'length', factor: 9.4607304725808e15, label: 'light-years' },
  lightyears: { category: 'length', factor: 9.4607304725808e15, label: 'light-years' },
  // Mass (base: kilogram)
  kg: { category: 'mass', factor: 1, label: 'kilograms' },
  kilogram: { category: 'mass', factor: 1, label: 'kilograms' },
  kilograms: { category: 'mass', factor: 1, label: 'kilograms' },
  g: { category: 'mass', factor: 0.001, label: 'grams' },
  gram: { category: 'mass', factor: 0.001, label: 'grams' },
  grams: { category: 'mass', factor: 0.001, label: 'grams' },
  mg: { category: 'mass', factor: 1e-6, label: 'milligrams' },
  lb: { category: 'mass', factor: 0.45359237, label: 'pounds' },
  lbs: { category: 'mass', factor: 0.45359237, label: 'pounds' },
  pound: { category: 'mass', factor: 0.45359237, label: 'pounds' },
  pounds: { category: 'mass', factor: 0.45359237, label: 'pounds' },
  oz: { category: 'mass', factor: 0.028349523125, label: 'ounces' },
  ounce: { category: 'mass', factor: 0.028349523125, label: 'ounces' },
  ounces: { category: 'mass', factor: 0.028349523125, label: 'ounces' },
  ton: { category: 'mass', factor: 907.18474, label: 'US tons' },
  tons: { category: 'mass', factor: 907.18474, label: 'US tons' },
  tonne: { category: 'mass', factor: 1000, label: 'metric tonnes' },
  tonnes: { category: 'mass', factor: 1000, label: 'metric tonnes' },
  stone: { category: 'mass', factor: 6.35029318, label: 'stone' },
  // Speed (base: m/s)
  mps: { category: 'speed', factor: 1, label: 'meters per second' },
  ms: { category: 'speed', factor: 1, label: 'meters per second' },
  kph: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kmh: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kmph: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kilometersperhour: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  mph: { category: 'speed', factor: 0.44704, label: 'mph' },
  milesperhour: { category: 'speed', factor: 0.44704, label: 'mph' },
  knot: { category: 'speed', factor: 0.514444, label: 'knots' },
  knots: { category: 'speed', factor: 0.514444, label: 'knots' },
  mach: { category: 'speed', factor: 343, label: 'Mach' },
  // Volume (base: liter)
  l: { category: 'volume', factor: 1, label: 'liters' },
  liter: { category: 'volume', factor: 1, label: 'liters' },
  liters: { category: 'volume', factor: 1, label: 'liters' },
  litre: { category: 'volume', factor: 1, label: 'liters' },
  litres: { category: 'volume', factor: 1, label: 'liters' },
  ml: { category: 'volume', factor: 0.001, label: 'milliliters' },
  gal: { category: 'volume', factor: 3.785411784, label: 'US gallons' },
  gallon: { category: 'volume', factor: 3.785411784, label: 'US gallons' },
  gallons: { category: 'volume', factor: 3.785411784, label: 'US gallons' },
  cup: { category: 'volume', factor: 0.2365882365, label: 'cups' },
  cups: { category: 'volume', factor: 0.2365882365, label: 'cups' },
  floz: { category: 'volume', factor: 0.0295735295625, label: 'fluid ounces' },
  pt: { category: 'volume', factor: 0.473176473, label: 'pints' },
  pint: { category: 'volume', factor: 0.473176473, label: 'pints' },
  pints: { category: 'volume', factor: 0.473176473, label: 'pints' },
  // Data (base: byte)
  b: { category: 'data', factor: 1, label: 'bytes' },
  byte: { category: 'data', factor: 1, label: 'bytes' },
  bytes: { category: 'data', factor: 1, label: 'bytes' },
  kb: { category: 'data', factor: 1024, label: 'KB' },
  mb: { category: 'data', factor: 1024 ** 2, label: 'MB' },
  gb: { category: 'data', factor: 1024 ** 3, label: 'GB' },
  tb: { category: 'data', factor: 1024 ** 4, label: 'TB' },
  pb: { category: 'data', factor: 1024 ** 5, label: 'PB' },
  // Time (base: second)
  s: { category: 'time', factor: 1, label: 'seconds' },
  sec: { category: 'time', factor: 1, label: 'seconds' },
  second: { category: 'time', factor: 1, label: 'seconds' },
  seconds: { category: 'time', factor: 1, label: 'seconds' },
  min: { category: 'time', factor: 60, label: 'minutes' },
  minute: { category: 'time', factor: 60, label: 'minutes' },
  minutes: { category: 'time', factor: 60, label: 'minutes' },
  hr: { category: 'time', factor: 3600, label: 'hours' },
  hour: { category: 'time', factor: 3600, label: 'hours' },
  hours: { category: 'time', factor: 3600, label: 'hours' },
  day: { category: 'time', factor: 86400, label: 'days' },
  days: { category: 'time', factor: 86400, label: 'days' },
  week: { category: 'time', factor: 604800, label: 'weeks' },
  weeks: { category: 'time', factor: 604800, label: 'weeks' },
  year: { category: 'time', factor: 31557600, label: 'years' },
  years: { category: 'time', factor: 31557600, label: 'years' },
  // Energy (base: joule)
  j: { category: 'energy', factor: 1, label: 'joules' },
  joule: { category: 'energy', factor: 1, label: 'joules' },
  joules: { category: 'energy', factor: 1, label: 'joules' },
  kj: { category: 'energy', factor: 1000, label: 'kilojoules' },
  gj: { category: 'energy', factor: 1e9, label: 'gigajoules' },
  kwh: { category: 'energy', factor: 3.6e6, label: 'kWh' },
  cal: { category: 'energy', factor: 4.184, label: 'calories' },
  kcal: { category: 'energy', factor: 4184, label: 'kcal' },
  // Pressure (base: pascal)
  pa: { category: 'pressure', factor: 1, label: 'pascals' },
  kpa: { category: 'pressure', factor: 1000, label: 'kPa' },
  bar: { category: 'pressure', factor: 100000, label: 'bar' },
  atm: { category: 'pressure', factor: 101325, label: 'atm' },
  psi: { category: 'pressure', factor: 6894.757, label: 'psi' },
};

function normUnit(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isTempUnit(u: string): 'c' | 'f' | 'k' | null {
  if (['c', 'celsius', 'centigrade', 'degc'].includes(u)) return 'c';
  if (['f', 'fahrenheit', 'degf'].includes(u)) return 'f';
  if (['k', 'kelvin'].includes(u)) return 'k';
  return null;
}

export function convertPhysicalUnits(
  value: number,
  fromUnit: string,
  toUnit: string
): CalculationResult {
  if (!Number.isFinite(value)) throw new Error('Invalid numeric value.');
  const f = normUnit(fromUnit);
  const t = normUnit(toUnit);

  const tf = isTempUnit(f);
  const tt = isTempUnit(t);
  if (tf && tt) {
    const celsius =
      tf === 'c' ? value : tf === 'f' ? ((value - 32) * 5) / 9 : value - 273.15;
    const out =
      tt === 'c' ? celsius : tt === 'f' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
    const unitSym = tt === 'c' ? '°C' : tt === 'f' ? '°F' : 'K';
    const fromSym = tf === 'c' ? '°C' : tf === 'f' ? '°F' : 'K';
    const rounded = Number(out.toFixed(2));
    return {
      expression: `${value} ${fromSym} → ${unitSym}`,
      result: `${rounded} ${unitSym}`,
      numericValue: out,
    };
  }

  const fromDef = UNIT_TABLE[f];
  const toDef = UNIT_TABLE[t];
  if (!fromDef || !toDef) {
    throw new Error(`Unsupported unit conversion from "${fromUnit}" to "${toUnit}".`);
  }
  if (fromDef.category !== toDef.category) {
    throw new Error(`Cannot convert ${fromDef.category} (${fromUnit}) to ${toDef.category} (${toUnit}).`);
  }

  const converted = (value * fromDef.factor) / toDef.factor;
  const formatted =
    Math.abs(converted) >= 1e10 || (converted !== 0 && Math.abs(converted) < 1e-4)
      ? converted.toExponential(4).replace(/\.?0+e/, 'e')
      : Number(converted.toPrecision(7)).toLocaleString('en-US', {
          maximumFractionDigits: 4,
        });

  return {
    expression: `${value} ${fromDef.label} → ${toDef.label}`,
    result: `${formatted} ${toDef.label}`,
    numericValue: converted,
  };
}

// --- Live Weather via Open-Meteo (free, no key needed) ---

const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Light snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Light snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with light hail',
  99: 'Thunderstorm with heavy hail',
};

export async function fetchLiveWeather(location: string): Promise<WeatherResult> {
  const query = location.trim().slice(0, 100);
  if (!query) throw new Error('Location is required.');

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    query
  )}&count=1&language=en&format=json`;
  const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(6000) });
  if (!geoRes.ok) throw new Error(`Geocoding service returned ${geoRes.status}.`);
  const geoData = (await geoRes.json()) as {
    results?: Array<{
      name: string;
      country?: string;
      admin1?: string;
      latitude: number;
      longitude: number;
    }>;
  };
  const place = geoData.results?.[0];
  if (!place) {
    throw new Error(`Could not locate "${query}".`);
  }

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;
  const wxRes = await fetch(forecastUrl, { signal: AbortSignal.timeout(6000) });
  if (!wxRes.ok) throw new Error(`Weather service returned ${wxRes.status}.`);
  const wxData = (await wxRes.json()) as {
    current?: {
      temperature_2m: number;
      relative_humidity_2m: number;
      apparent_temperature: number;
      weather_code: number;
      wind_speed_10m: number;
      time: string;
    };
    daily?: {
      temperature_2m_max: number[];
      temperature_2m_min: number[];
    };
  };

  const cur = wxData.current;
  if (!cur) throw new Error('Weather data unavailable for that location.');

  const toF = (c: number) => Math.round((c * 9) / 5 + 32);
  const highC = Math.round(wxData.daily?.temperature_2m_max?.[0] ?? cur.temperature_2m);
  const lowC = Math.round(wxData.daily?.temperature_2m_min?.[0] ?? cur.temperature_2m);
  const tempC = Math.round(cur.temperature_2m);
  const feelsC = Math.round(cur.apparent_temperature);
  const windKph = Math.round(cur.wind_speed_10m);

  return {
    location: place.admin1 && place.admin1 !== place.name ? `${place.name}, ${place.admin1}` : place.name,
    country: place.country ?? '',
    temperatureC: tempC,
    temperatureF: toF(cur.temperature_2m),
    feelsLikeC: feelsC,
    feelsLikeF: toF(cur.apparent_temperature),
    humidity: Math.round(cur.relative_humidity_2m),
    windKph,
    windMph: Math.round(cur.wind_speed_10m * 0.621371),
    condition: WMO_CODES[cur.weather_code] ?? 'Variable conditions',
    highC,
    lowC,
    highF: toF(highC),
    lowF: toF(lowC),
    observedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

// --- World Clock ---

const CITY_TIMEZONES: Record<string, string> = {
  malibu: 'America/Los_Angeles',
  'los angeles': 'America/Los_Angeles',
  la: 'America/Los_Angeles',
  'san francisco': 'America/Los_Angeles',
  seattle: 'America/Los_Angeles',
  'new york': 'America/New_York',
  nyc: 'America/New_York',
  manhattan: 'America/New_York',
  boston: 'America/New_York',
  miami: 'America/New_York',
  toronto: 'America/Toronto',
  chicago: 'America/Chicago',
  austin: 'America/Chicago',
  denver: 'America/Denver',
  london: 'Europe/London',
  uk: 'Europe/London',
  dublin: 'Europe/Dublin',
  paris: 'Europe/Paris',
  berlin: 'Europe/Berlin',
  munich: 'Europe/Berlin',
  zurich: 'Europe/Zurich',
  rome: 'Europe/Rome',
  madrid: 'Europe/Madrid',
  amsterdam: 'Europe/Amsterdam',
  dubai: 'Asia/Dubai',
  mumbai: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  kolkata: 'Asia/Kolkata',
  bangalore: 'Asia/Kolkata',
  bengaluru: 'Asia/Kolkata',
  india: 'Asia/Kolkata',
  singapore: 'Asia/Singapore',
  bangkok: 'Asia/Bangkok',
  'hong kong': 'Asia/Hong_Kong',
  beijing: 'Asia/Shanghai',
  shanghai: 'Asia/Shanghai',
  seoul: 'Asia/Seoul',
  tokyo: 'Asia/Tokyo',
  japan: 'Asia/Tokyo',
  sydney: 'Australia/Sydney',
  melbourne: 'Australia/Melbourne',
  auckland: 'Pacific/Auckland',
  utc: 'UTC',
  gmt: 'UTC',
  moscow: 'Europe/Moscow',
  cairo: 'Africa/Cairo',
  johannesburg: 'Africa/Johannesburg',
  'sao paulo': 'America/Sao_Paulo',
  'mexico city': 'America/Mexico_City',
  honolulu: 'Pacific/Honolulu',
  anchorage: 'America/Anchorage',
};

export function resolveWorldTime(location: string): WorldTimeResult {
  const cleaned = location.trim();
  const key = cleaned.toLowerCase();
  const tz = CITY_TIMEZONES[key] ?? cleaned;

  const now = new Date();
  let time: string;
  let date: string;
  let offsetLabel: string;
  try {
    time = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(now);
    date = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(now);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(now);
    offsetLabel = parts.find((p) => p.type === 'timeZoneName')?.value ?? tz;
  } catch {
    throw new Error(`Unknown city or IANA timezone "${cleaned}".`);
  }

  return {
    location: cleaned,
    timezone: tz,
    time,
    date,
    offsetLabel,
  };
}

export function runRandomUtility(args: {
  mode?: string;
  sides?: number;
  count?: number;
  min?: number;
  max?: number;
}): { summary: string; values: Array<string | number> } {
  const mode = (args.mode || 'coin').toLowerCase();
  const count = Math.min(20, Math.max(1, Math.round(Number(args.count) || 1)));

  if (mode === 'coin') {
    const values = Array.from({ length: count }, () =>
      Math.random() < 0.5 ? 'Heads' : 'Tails'
    );
    return {
      summary: count === 1 ? `Coin flip: ${values[0]}` : `Coin flips: ${values.join(', ')}`,
      values,
    };
  }

  if (mode === 'dice') {
    const sides = Math.min(1000, Math.max(2, Math.round(Number(args.sides) || 6)));
    const values = Array.from({ length: count }, () => Math.floor(Math.random() * sides) + 1);
    const total = values.reduce((a, b) => a + b, 0);
    return {
      summary:
        count === 1
          ? `Rolled d${sides}: ${values[0]}`
          : `Rolled ${count}d${sides}: [${values.join(', ')}] (total ${total})`,
      values,
    };
  }

  const rawMin = Math.round(Number.isFinite(Number(args.min)) ? Number(args.min) : 1);
  const rawMax = Math.round(Number.isFinite(Number(args.max)) ? Number(args.max) : 100);
  const lo = Math.min(rawMin, rawMax);
  const hi = Math.max(rawMin, rawMax);
  const value = Math.floor(Math.random() * (hi - lo + 1)) + lo;
  return {
    summary: `Random integer (${lo}–${hi}): ${value}`,
    values: [value],
  };
}
