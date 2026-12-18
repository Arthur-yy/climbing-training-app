import './style.css';
import samplePlan from './data/sample-plan.json';
import { validatePlan } from './domain/validate';
import { browserStore, Repository } from './storage/store';
import { App } from './ui/app';

// 内置计划在启动时也过一遍校验：改坏了示例 JSON 会立刻在控制台看到
const sample = validatePlan(samplePlan);
if (!sample.ok) console.error('内置示例计划无效：', sample.errors);
const builtIn = sample.ok ? [sample.plan] : [];

const { store, persistent } = browserStore();
const root = document.getElementById('app');
if (root) new App(root, new Repository(store, builtIn), persistent).mount();
