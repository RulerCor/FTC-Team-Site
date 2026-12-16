import type { FastifyInstance } from 'fastify';
import type { Context } from '../core/shared.js';
import { apiPrefix } from '../core/shared.js';

interface Work {
  id: string;
  version: number;
  draft: number;
}
/** Exercise the real publishing and permissions APIs, not a second privileged database write path.
 * Every person, file and event in this function is fictitious. */
export async function seedDemo(app: FastifyInstance, ctx: Context) {
  const { config } = ctx;
  if (config.mode !== 'demo' || config.database !== 'memory://' || config.host !== '127.0.0.1')
    throw new Error('仅可向临时本机演示库写入样例');
  const features = config.features;
  const expiresAt = new Date(+ctx.now() + 365 * 86400000).toISOString();
  let cookie = '';
  async function send<T = unknown>(
    route: string,
    body: object,
    method: 'POST' | 'PUT' = 'POST',
    extra: Record<string, string> = {},
  ) {
    const res = await app.inject({
      method,
      url: apiPrefix + route,
      headers: { 'x-site-request': '1', cookie, ...extra },
      payload: body,
    });
    if (res.statusCode !== 200) throw new Error(`创建样例失败 ${route}: ${res.body}`);
    const session = res.cookies.find((c) => c.name === 'team_session');
    if (session) cookie = `team_session=${session.value}`;
    return res.json<T>();
  }
  const publish = (d: Work) =>
    send<Work>(`/editor/documents/${d.id}/commands`, { action: 'publish', expectedVersion: d.version });
  const live = async (data: object) => publish(await send<Work>('/editor/documents', data));
  await send('/auth/demo', { as: 'owner' });
  await live({
    kind: 'site',
    title: 'FTC 机器人战队 · 演示站',
    summary: '以下为合成样例，不代表真实队史或人员。',
    teamNumber: '8347',
    contact: 'team@example.org',
  });
  const category = await live({ kind: 'category', title: '工程记录' });
  let seasonId: string | undefined;
  if (features.seasons) {
    const season = await live({
      kind: 'season',
      title: '演示赛季',
      slug: 'demo-season',
      starts: '2026-09-01',
      ends: '2027-06-30',
      summary: '虚构样例，用于演示赛季归档。',
      blocks: [
        { type: 'text', heading: '示例赛季', body: '本页会自动聚合属于这个赛季的工程记录。' },
        { type: 'posts' },
      ],
    });
    seasonId = season.id;
    await send('/editor/current-season', { expectedVersion: 0, seasonId }, 'PUT');
  }
  const about = await live({
    kind: 'page',
    slot: 'about',
    title: '关于战队',
    summary: 'FIRST 科技挑战赛（FTC）机器人战队演示站。',
    blocks: [
      {
        type: 'text',
        heading: '从第一次比赛出发',
        body: '在 FIRST 科技挑战赛中，学生们共同设计、制造和编程，让机器人在自主阶段和手动控制阶段完成赛季任务。每个赛季从解读规则开始，一直到机器人走上赛场。',
      },
      {
        type: 'text',
        heading: '关于这份档案',
        body: '这里收录赛季、工程记录与共享资料。当前为本地演示，赛季、文章、队员和资料均为合成样例。',
        links: [
          {
            label: 'FIRST 官方赛事页',
            target: { type: 'external', url: 'https://ftc-events.firstinspires.org/' },
          },
        ],
      },
    ],
  });
  const topic = await live({
    kind: 'page',
    title: '工程开放日 · 示例',
    slug: 'open-day',
    template: 'event',
    blocks: [
      { type: 'text', heading: '活动简介', body: '这是一个虚构专题。可从这个页面创建定向文章。' },
      { type: 'posts', heading: '现场记录', mode: 'assigned' },
    ],
  });
  const post = await live({
    kind: 'post',
    title: '怎样整理一次测试记录？',
    slug: 'example-notes',
    categoryId: category.id,
    seasonId,
    targetPageId: topic.id,
    tags: ['工程', '演示'],
    blocks: [
      {
        type: 'text',
        heading: '先写问题，再记观察',
        body: '把测试条件、预期、实际观察和下一步分开记录。此文仅作为排版样例。',
      },
    ],
  });
  for (const [title, slug, body] of [
    [
      '从草图到原型：如何组织一次设计评审',
      'design-review',
      '带上任务限制、草图和可运行的原型。评审时先演示动作，再把不同方案放在相同条件下比较，最后记录下一轮要验证的假设。',
    ],
    [
      '自动阶段调试：把一段路线拆成三个问题',
      'route-testing',
      '起点是否一致？转弯后角度是否准确？终点偏差是否可重复？对每一段单独记录数据，再回到整条路线复测。',
    ],
  ])
    await live({
      kind: 'post',
      title,
      slug,
      categoryId: category.id,
      seasonId,
      byline: '工程组 · 示例',
      blocks: [{ type: 'text', body }],
    });
  if (features.members) {
    const person = await send<{ id: string }>('/archive/members', {
      name: '合成队员 01',
      code: 'SAMPLE-01',
      role: '项目记录',
      skills: ['文档'],
      notes: '仅档案员可见的合成备注。',
      assignments: seasonId
        ? [{ seasonId, group: '工程组', role: '项目记录', contribution: '整理样例' }]
        : [],
    });
    const profile = await send<Work>(`/archive/members/${person.id}/profile`, {
      kind: 'profile',
      title: '队员甲（虚构）',
      slug: 'demo-member',
      role: '项目记录',
      skills: ['文档'],
      highlights: [post.id],
      seasons: seasonId
        ? [{ seasonId, group: '工程组', role: '项目记录', contribution: '编写开放日样例' }]
        : [],
    });
    await send(
      `/archive/members/${person.id}/consent`,
      { action: 'grant', revision: profile.draft, expiresAt, evidence: 'DEMO-ONLY' },
      'PUT',
    );
    await publish(profile);
    await live({
      kind: 'page',
      slot: 'members',
      title: '队员 · 演示',
      template: 'collection',
      blocks: [
        { type: 'text', body: '本页只有经授权的合成简介。' },
        { type: 'members', heading: '队员简介' },
      ],
    });
  }
  if (features.resources) {
    await live({
      kind: 'page',
      slot: 'resources',
      title: '分享资料',
      template: 'collection',
      blocks: [
        { type: 'text', heading: '资料说明', body: '按分类和赛季查找资料。使用前请核对版本、作者和许可。' },
        { type: 'resources', heading: '可下载的样例' },
      ],
    });
    for (const visibility of ['public', 'team'] as const) {
      const name = visibility === 'public' ? '测试记录模板' : '队内交接清单';
      const content =
        visibility === 'public'
          ? '## 日期和条件\n\n## 预期与实际观察\n\n## 下一步'
          : '- 复核本期草稿\n- 核实人员任期\n- 交接资料许可';
      const boundary = '----ftc8347sample';
      const body = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${visibility}-demo.md"\r\nContent-Type: text/markdown\r\n\r\n# ${name}（合成演示）\n\n${content}\n\r\n--${boundary}--\r\n`,
      );
      const asset = await send<Work>('/editor/assets', body, 'POST', {
        'content-type': 'multipart/form-data; boundary=' + boundary,
      });
      await send(
        `/editor/assets/${asset.id}/permission`,
        {
          action: 'approve',
          expectedVersion: asset.version,
          scopes: ['file-' + visibility],
          reviewed: true,
          expiresAt,
          credit: '演示站',
          evidence: 'DEMO-ONLY',
        },
        'PUT',
      );
      await live({
        kind: 'resource',
        title: name + ' · 示例',
        summary: '仅用于本机联调的 Markdown 文件。',
        slug: `${visibility}-guide`,
        visibility,
        versionLabel: '1.0',
        category: '模板',
        tags: ['记录'],
        seasonId,
        license: visibility === 'public' ? 'CC0 1.0' : '仅限队内',
        credit: '演示站',
        source: { type: 'file', assetId: asset.id },
      });
    }
  }
  await live({
    kind: 'page',
    slot: 'home',
    title: '首页',
    blocks: [
      {
        type: 'hero',
        heading: 'FTC Robotics',
        body: 'FIRST 科技挑战赛机器人战队',
        buttons: [
          { label: '了解战队', target: { type: 'internal', id: about.id } },
          ...(seasonId ? [{ label: '赛季档案', target: { type: 'collection', name: 'seasons' } }] : []),
        ],
      },
      { type: 'posts', heading: '近期动态' },
      ...(features.members ? [{ type: 'members', heading: '队员' }] : []),
      ...(features.resources ? [{ type: 'resources', heading: '分享资料' }] : []),
    ],
  });
  const entry = (label: string, name: string) => ({ label, target: { type: 'collection', name } });
  await live({
    kind: 'menu',
    footer: [{ label: '开放日 · 示例', target: { type: 'internal', id: topic.id } }],
    header: [
      entry('首页', 'home'),
      { label: '关于战队', target: { type: 'internal', id: about.id } },
      ...(features.seasons ? [entry('赛季档案', 'seasons')] : []),
      entry('战队动态', 'posts'),
      ...(features.members ? [entry('队员介绍', 'members')] : []),
      ...(features.resources ? [entry('资料分享', 'resources')] : []),
    ],
  });
  await send('/auth/logout', {});
}
