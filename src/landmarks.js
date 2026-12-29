import { buildGrove } from './changGrove.js';
import { addLake, windMap } from './changLake.js';
import { addRiver, OUTLET } from './changRiver.js';
import { buildWalk } from './changWalk.js';
import { addStones } from './changRock.js';
import { buildValleyWalk } from './changValley.js';
import { buildThermal } from './changThermal.js';

export function buildLandmarks({ scene, height, random, sunDir, skyColor, season = { value: 0 } }) {
  const uniforms = {
    uWind: { value: windMap(random) },
    uTime: { value: 0 },
    uSun: { value: sunDir },
    uSky: { value: skyColor },
    uWinter: season,
    uClouds: { value: 0 },
  };
  uniforms.uWeather = { value: uniforms.uWind.value };
  addLake(scene, height, OUTLET, uniforms);
  const river = addRiver(scene, uniforms, random);
  const { deck, walk, walkwayHeight, obstacles, updateWalk } = buildWalk(scene, height, random);
  const valley = buildValleyWalk(scene, height, random, obstacles);
  const updateSprings = buildThermal(scene, height, random, uniforms);
  const updateStones = addStones(scene, height, random, season, uniforms.uWind, valley.walkwayHeight);
  const grove = buildGrove(scene, height, random, obstacles, uniforms);
  const views = [
    {
      id: 'tianchi',
      name: '天池全景',
      desc: '从北坡上空俯瞰火山口，山脊环抱深蓝色的湖面。',
      eye: [1250, 2030, -4270],
      target: [45, 45, 160],
    },
    {
      id: 'terrace',
      name: '北坡观景台',
      desc: '沿木栈道走到观景台，越过栏杆眺望天池南岸。',
      eye: [749.8, deck + 1.85, -2204.3],
      target: [-30, 54, 10],
    },
    {
      id: 'outlet',
      name: '闼门与乘槎河',
      desc: '天池水从北侧的闼门流出，沿乘槎河向北流约 1,250 米。',
      eye: [-520, 189, -2890],
      target: [-270, 16, -2220],
    },
    {
      id: 'waterfall',
      name: '长白瀑布',
      desc: '乘槎河在断崖处跌落 68 米，水雾从谷底升起。',
      eye: [-405, -35, -3258],
      target: [-454, -68, -3140],
    },
    {
      id: 'lakeside',
      name: '天池水面',
      desc: '贴近水面仰望北岸，波纹中可以看到火山口山脊的倒影。',
      eye: [-595, 4.6, -1080],
      target: [183, 60, -1640],
    },
    {
      id: 'ridge',
      name: '西侧山脊',
      desc: '从西侧山脊上方横望天池，远处是火山口东侧的陡峭内壁。',
      eye: [-2180, 725, -1190],
      target: [270, 45, 440],
    },
  ];
  const stations = Object.fromEntries(views.map((v) => [v.id, v]));
  const [sx, sy, sz] = valley.walk[62];
  const spring = {
    id: 'julong',
    name: '聚龙温泉群',
    desc: '栈道下，热泉从浅滩涌出。泉水流过的地方，矿物沉积染出金黄、青绿和铁锈色。',
    eye: [sx, sy + 2.2, sz],
    target: [-151, -241.2, -3539],
  };
  const eye = ([x, y, z], offset = 1.77) => [x, y + offset, z];
  let sky;
  return {
    views: [
      stations.tianchi,
      {
        id: 'summitPath',
        name: '登顶木阶',
        desc: '沿着木阶向上，越过铺满火山碎石的山坡，前方就是天池北岸。',
        eye: eye(walk[110]),
        target: eye(walk[145], 1.55),
      },
      stations.terrace,
      stations.ridge,
      stations.lakeside,
      stations.outlet,
      spring,
      {
        id: 'baihe',
        name: '二道白河木桥',
        desc: '站在木桥上，逆着白色的急流望向上游。两岸大大小小的岩块将水流分开。',
        eye: eye(valley.walk[338], 1.93),
        target: [-216, -233.4, -3462],
      },
      valley.view,
      stations.waterfall,
      ...grove.views,
    ],
    walk,
    obstacles,
    walkwayHeight: (x, z) =>
      walkwayHeight(x, z) ?? valley.walkwayHeight(x, z) ?? grove.walkwayHeight(x, z),
    trails: [
      {
        name: '北坡登顶栈道',
        walk,
        viewId: 'terrace',
        viewIds: ['tianchi', 'summitPath', 'terrace', 'lakeside', 'ridge', 'outlet'],
        stops: [
          ['栈道入口', 0],
          ['登顶木阶', walk[110]],
          ['山脊缓台', walk[233]],
          ['北坡观景台', 1],
        ],
      },
      {
        name: '聚龙泉至长白瀑布',
        walk: valley.walk,
        viewId: 'julong',
        viewIds: ['julong', 'baihe', 'fallsWalk', 'waterfall'],
        aim: [-454, -53, -3139],
        stops: [
          ['温泉入口', 0],
          ['聚龙温泉群', valley.walk[62]],
          ['二道白河木桥', valley.walk[338]],
          ['折返坡', 0.43],
          ['观瀑栈道', 0.75],
          ['长白瀑布', 1],
        ],
      },
      {
        name: '岳桦林至绿渊潭',
        walk: grove.walk,
        viewId: 'birches',
        viewIds: grove.views.map((v) => v.id),
        aim: [128, -442, -6102],
        stops: [
          ['岳桦林入口', 0],
          ['林间木阶', grove.walk[280]],
          ['银环湖题石', grove.walk[678]],
          ['林间谷地', grove.walk[1150]],
          ['绿渊潭东岸', grove.walk[1950]],
          ['潭畔观瀑台', 1],
        ],
      },
    ],
    update(seconds, camera) {
      sky ??= scene.getObjectByName('Atmosphere')?.material?.uniforms;
      if (sky?.weather) {
        uniforms.uWeather.value = sky.weather.value;
        uniforms.uClouds.value = sky.coverage.value;
      }
      uniforms.uTime.value = seconds;
      river.visible = camera.position.z < 600 && Math.abs(camera.position.x) < 3800;
      updateWalk(camera);
      updateStones(camera);
      valley.update(camera);
      updateSprings(camera);
      grove.update(camera);
    },
  };
}
