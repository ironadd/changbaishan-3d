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
  let sky;
  return {
    views: [
      stations.tianchi,
      stations.terrace,
      stations.ridge,
      stations.lakeside,
      stations.outlet,
      spring,
      valley.view,
      stations.waterfall,
    ],
    walk,
    obstacles,
    walkwayHeight: (x, z) => walkwayHeight(x, z) ?? valley.walkwayHeight(x, z),
    trails: [
      { name: '北坡登顶栈道', walk, viewId: 'terrace' },
      { name: '聚龙泉至长白瀑布', walk: valley.walk, viewId: 'julong' },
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
    },
  };
}
