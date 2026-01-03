const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const gameOverElement = document.getElementById('gameOver');
const restartBtn = document.getElementById('restartBtn');

// 加载角色图片
const playerSprite = new Image();
playerSprite.src = 'player.png'; // 请确保将图片保存为 player.png 并放在同一目录下

// 设置画布大小
canvas.width = 800;
canvas.height = 200;

// 游戏变量
let gameRunning = false;
let score = 0;
let gameSpeed = 5;
let animationId;

// 角色对象
const player = {
    x: 50,
    y: 150,
    // 物理碰撞箱尺寸 (逻辑尺寸)
    hitboxWidth: 40,
    hitboxHeight: 40,
    
    // 为了兼容现有代码，保留 width/height 属性作为碰撞箱属性
    get width() { return this.hitboxWidth; },
    get height() { return this.hitboxHeight; },

    dy: 0,
    jumpPower: -15,
    originalGravity: 0.8,
    gravity: 0.8,
    grounded: false,
    
    // 动画相关
    frameX: 0,
    frameY: 1, // 修正：强制使用第二行（朝右）
    gameFrame: 0,
    staggerFrames: 20, // 减慢动画速度：数值越大越慢（原为10）
    scale: 1.2, // 基础缩放比例
    
    draw: function() {
        // 如果图片加载完成
        if (playerSprite.complete && playerSprite.naturalWidth !== 0) {
            // 计算每一帧的宽度和高度 (假设是 3列 2行)
            const spriteWidth = playerSprite.width / 3;
            const spriteHeight = playerSprite.height / 2;
            
            // 计算显示尺寸：
            // 宽度额外乘以 1.4，解决"太窄"的问题
            const visualWidth = spriteWidth * this.scale * 1.4;
            const visualHeight = spriteHeight * this.scale;
            
            // 计算绘制坐标
            const drawX = this.x - (visualWidth - this.hitboxWidth) / 2;
            
            // y轴计算：
            // 碰撞箱底部 = this.y + this.hitboxHeight
            // 我们希望图片的"脚底"对齐碰撞箱底部
            // 加上 75px 的额外下沉偏移，让脚踩实地面 (红线位置)
            // 之前 85px 太低，65px 太高，取中间值 75px
            const drawY = (this.y + this.hitboxHeight) - visualHeight + 75;
            
            ctx.drawImage(
                playerSprite, 
                this.frameX * spriteWidth, 
                this.frameY * spriteHeight, 
                spriteWidth, 
                spriteHeight, 
                drawX, 
                drawY, 
                visualWidth, 
                visualHeight
            );
        } else {
            // 图片未加载时的备选显示
            ctx.fillStyle = '#535353';
            ctx.fillRect(this.x, this.y, this.width, this.height);
        }
    },
    
    jump: function() {
        // 容错跳跃：只要在地面或离地面非常近（5像素内）都允许跳跃
        // 这解决了浮点数精度或一帧之差导致无法起跳的问题
        if (this.grounded || this.y + this.height >= canvas.height - 5) {
            this.dy = this.jumpPower;
            this.grounded = false;
        }
    },
    
    update: function() {
        // 应用重力
        this.dy += this.gravity;
        this.y += this.dy;

        // 地面检测 (基于碰撞箱)
        // 使用 >= 确保正好在地面上时也被视为着地
        if (this.y + this.hitboxHeight >= canvas.height) {
            this.y = canvas.height - this.hitboxHeight;
            this.dy = 0;
            this.grounded = true;
        } else {
            this.grounded = false;
        }

        // 动画逻辑
        if (this.grounded) {
            // 跑步动画
            // 修正：强制使用第二行（朝右）
            this.frameY = 1; 
            this.gameFrame++;
            if (this.gameFrame % this.staggerFrames === 0) {
                if (this.frameX < 2) this.frameX++;
                else this.frameX = 0;
            }
        } else {
            // 跳跃时显示特定帧
            this.frameY = 1;
            this.frameX = 0;
        }

        this.draw();
    }
};

// 障碍物管理
let obstacles = [];
let spawnTimer = 0;
let initialSpawnRate = 100;
let spawnRate = initialSpawnRate;

// 像素画绘制工具函数
// matrix: 0/1 矩阵或颜色代码矩阵
// pixelSize: 单个像素块的大小
// colorMap: 字符到颜色的映射（如果是字符矩阵）
function drawPixelSprite(ctx, matrix, x, y, pixelSize, colorMap) {
    for (let r = 0; r < matrix.length; r++) {
        for (let c = 0; c < matrix[r].length; c++) {
            const code = matrix[r][c];
            if (code !== 0 && code !== ' ') { // 0 或空格代表透明
                ctx.fillStyle = colorMap ? colorMap[code] : '#000';
                ctx.fillRect(x + c * pixelSize, y + r * pixelSize, pixelSize, pixelSize);
            }
        }
    }
}

// 赛博朋克/日落风格调色板
const colors = {
    skyTop: '#1a1a2e',      // 深蓝夜空
    skyBottom: '#e94560',   // 粉红晚霞
    ground: '#0f3460',      // 深色柏油路
    groundLine: '#e94560',  // 地面反光/网格线
    sun: '#ffd93d',         // 黄色落日
    cloudLight: '#ff6b6b',  // 粉色云朵高光
    cloudDark: '#5c2a9d',   // 紫色云朵暗部
    silhouette: '#000000',  // 黑色剪影
    star: '#ffffff',        // 星星
    poleLight: '#00ffff',   // 电线杆发光蓝
    poleBody: '#4a4e69',    // 电线杆杆身 (深灰紫，不纯黑)
    treeHighlight: '#c70039'// 树木边缘高光 (深红/紫)
};

// 像素素材数据 (更新为新风格)
const sprites = {
    // 椰子树 (替代仙人掌)
    // 1: 黑色剪影, 2: 边缘高光
    tree: [
        [0,0,0,0,0,0,2,2,2,0,0,0,0,0],
        [0,0,0,0,0,2,1,1,1,2,0,0,0,0],
        [0,0,0,2,1,1,1,1,1,1,2,2,0,0],
        [0,0,2,1,1,1,1,1,1,1,1,1,2,0],
        [0,2,1,1,0,0,1,1,1,0,0,2,1,2],
        [2,1,0,0,0,0,1,1,1,0,0,0,0,1],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0],
        [0,0,0,0,0,0,1,1,1,0,0,0,0,0]
    ],
    // 街灯/电线杆 (替代小仙人掌)
    // 1: 杆身, 2: 发光灯头
    pole: [
        [0,0,1,1,1,1,0],
        [0,1,2,2,2,2,1],
        [0,0,1,2,2,1,0],
        [0,0,0,1,1,0,0],
        [0,0,0,1,1,0,0],
        [0,0,0,1,1,0,0],
        [0,0,0,1,1,0,0],
        [0,0,0,1,1,0,0],
        [0,0,1,1,1,1,0],
        [0,0,1,1,1,1,0]
    ],
    // 无人机/电子鸟
    drone: [
        [
            [0,0,1,1,1,1,0,0],
            [0,1,1,1,1,1,1,0],
            [1,1,0,1,1,0,1,1],
            [1,0,0,1,1,0,0,1],
            [0,0,0,1,1,0,0,0]
        ],
        [
            [0,0,1,1,1,1,0,0],
            [0,1,1,1,1,1,1,0],
            [1,1,1,1,1,1,1,1],
            [0,1,0,1,1,0,1,0],
            [0,0,0,1,1,0,0,0]
        ]
    ],
    // 电子流线云 (Synthwave风格)
    cloudStreaks: [
        // 样式1: 细长流线
        [
            [1,1,1,1,1,1,1,1,1,1,1,1,0,0],
            [0,0,0,1,1,1,1,1,1,1,1,1,1,1]
        ],
        // 样式2: 断断续续
        [
            [1,1,1,1,0,0,1,1,1,1,1,0,0,0],
            [0,0,1,1,1,1,1,1,1,1,1,1,1,0]
        ],
        // 样式3: 极简线条
        [
            [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]
        ]
    ],
    // 自动贩卖机 (替代石头)
    vending: [
        [0,1,1,1,1,1,0],
        [1,1,2,2,2,1,1],
        [1,1,2,2,2,1,1],
        [1,1,1,1,1,1,1],
        [1,1,3,3,3,1,1],
        [1,1,3,3,3,1,1],
        [1,1,1,1,1,1,1]
    ]
};

// 背景管理
const background = {
    buildings: [],
    stars: [],
    
    init: function() {
        this.buildings = [];
        this.stars = [];
        
        // 生成星星
        for (let i = 0; i < 50; i++) {
            this.stars.push({
                x: Math.random() * canvas.width,
                y: Math.random() * (canvas.height / 2),
                size: Math.random() * 2
            });
        }
        
        // 生成远景城市剪影
        let currentX = 0;
        while (currentX < canvas.width * 2) {
            const width = 30 + Math.random() * 50;
            const height = 50 + Math.random() * 100;
            this.buildings.push({
                x: currentX,
                y: canvas.height - 10, // 稍微低于地平线
                width: width,
                height: height,
                windows: [] // 随机生成窗户
            });
            
            // 为每个建筑生成窗户
            for (let wy = 10; wy < height - 10; wy += 15) {
                for (let wx = 5; wx < width - 5; wx += 10) {
                    if (Math.random() > 0.6) {
                        this.buildings[this.buildings.length-1].windows.push({
                            x: wx,
                            y: wy,
                            w: 4,
                            h: 6
                        });
                    }
                }
            }
            
            currentX += width;
        }
    },

    update: function() {
        // 移动星星 (极慢)
        this.stars.forEach(s => {
            s.x -= gameSpeed * 0.02;
            if (s.x < 0) s.x = canvas.width;
        });
        
        // 移动建筑 (慢速视差)
        this.buildings.forEach(b => {
            b.x -= gameSpeed * 0.2;
        });
        
        // 循环建筑
        if (this.buildings[0].x + this.buildings[0].width < 0) {
            let first = this.buildings.shift();
            first.x = this.buildings[this.buildings.length - 1].x + this.buildings[this.buildings.length - 1].width;
            this.buildings.push(first);
        }
    },

    drawSky: function() {
        // 1. 绘制渐变天空
        const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
        gradient.addColorStop(0, colors.skyTop);
        gradient.addColorStop(1, colors.skyBottom);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // 2. 绘制太阳 (背景层)
        ctx.fillStyle = colors.sun;
        ctx.beginPath();
        ctx.arc(canvas.width / 2, canvas.height - 40, 60, 0, Math.PI * 2);
        ctx.fill();
        
        // 太阳的扫描线效果 (vaporwave 风格)
        for(let i = 0; i < 60; i+=8) {
             ctx.fillStyle = colors.skyBottom; // 用天空色切割太阳
             ctx.fillRect(canvas.width/2 - 70, canvas.height - 40 - 60 + i + 60, 140, 4);
        }

        // 3. 绘制星星
        ctx.fillStyle = colors.star;
        this.stars.forEach(s => {
            ctx.fillRect(s.x, s.y, s.size, s.size);
        });
    },

    drawCity: function() {
        // 4. 绘制城市剪影
        ctx.fillStyle = '#000000'; // 纯黑剪影
        this.buildings.forEach(b => {
            // 楼体
            ctx.fillRect(b.x, canvas.height - b.height - 10, b.width, b.height);
            
            // 窗户 (紫色/粉色光)
            b.windows.forEach(w => {
                ctx.fillStyle = Math.random() > 0.5 ? '#e94560' : '#5c2a9d';
                ctx.fillRect(b.x + w.x, canvas.height - b.height - 10 + w.y, w.w, w.h);
            });
            ctx.fillStyle = '#000000'; // 重置回黑色
        });

        // 5. 绘制地面 (深色)
        ctx.fillStyle = colors.ground;
        ctx.fillRect(0, canvas.height - 10, canvas.width, 10);
        
        // 6. 地面透视线 (移动效果)
        ctx.strokeStyle = colors.groundLine;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, canvas.height - 10);
        ctx.lineTo(canvas.width, canvas.height - 10);
        ctx.stroke();
    }
};

class Obstacle {
    constructor() {
        this.x = canvas.width;
        this.markedForDeletion = false;
        this.pixelSize = 4;
        
        const rand = Math.random();
        
        if (rand < 0.4) {
            this.type = 'tree';
            this.matrix = sprites.tree;
            this.colorMap = { 
                1: colors.silhouette,  // 黑色主体
                2: colors.treeHighlight // 边缘高光
            }; 
            this.y = canvas.height - (this.matrix.length * this.pixelSize) - 10;
        } else if (rand < 0.7) {
            this.type = 'pole';
            this.matrix = sprites.pole;
            this.colorMap = { 
                1: colors.poleBody,   // 深灰紫杆身
                2: colors.poleLight   // 青色灯光
            }; 
            this.y = canvas.height - (this.matrix.length * this.pixelSize) - 10;
        } else if (rand < 0.85) {
            this.type = 'drone';
            this.matrix = sprites.drone;
            this.colorMap = { 1: '#00ffff' }; // 青色发光
            this.y = canvas.height - 60 - Math.random() * 40;
            this.frame = 0;
            this.frameTimer = 0;
        } else {
            this.type = 'vending';
            this.matrix = sprites.vending;
            this.colorMap = { 
                1: '#ff0055', // 红色外壳
                2: '#ffffff', // 亮窗
                3: '#00ffff'  // 底部蓝光
            };
            this.y = canvas.height - (this.matrix.length * this.pixelSize) - 10;
        }
        
        // 计算实际宽高
        if (this.type === 'drone') {
            this.width = this.matrix[0][0].length * this.pixelSize;
            this.height = this.matrix[0].length * this.pixelSize;
        } else {
            this.width = this.matrix[0].length * this.pixelSize;
            this.height = this.matrix.length * this.pixelSize;
        }
    }

    draw() {
        if (this.type === 'drone') {
            this.frameTimer++;
            if (this.frameTimer % 10 === 0) {
                this.frame = this.frame === 0 ? 1 : 0;
            }
            drawPixelSprite(ctx, this.matrix[this.frame], this.x, this.y, this.pixelSize, this.colorMap);
        } else {
            drawPixelSprite(ctx, this.matrix, this.x, this.y, this.pixelSize, this.colorMap);
        }
    }

    update() {
        this.x -= gameSpeed;
        this.draw();
    }
}

// 云朵 (更新为Synthwave流线型)
let clouds = [];
class Cloud {
    constructor() {
        this.x = canvas.width;
        // 随机分布在太阳周围或高空
        this.y = Math.random() * (canvas.height / 2); 
        this.speed = Math.random() * 0.2 + 0.05; // 移动更慢，像背景
        this.pixelSize = 4 + Math.random() * 4; // 更宽的像素
        
        // 随机选择一种流线云样式
        const typeIndex = Math.floor(Math.random() * sprites.cloudStreaks.length);
        this.matrix = sprites.cloudStreaks[typeIndex];
        
        // 随机颜色：深紫或暗红，低对比度
        this.color = Math.random() > 0.5 ? '#5c2a9d' : '#900c3f';
        // 如果位置很低（靠近地平线），颜色更红
        if (this.y > canvas.height / 3) {
            this.color = '#c70039';
        }
    }
    
    update() {
        this.x -= this.speed;
        this.draw();
    }
    
    draw() {
        // 设置透明度，让云朵融入背景
        ctx.globalAlpha = 0.6;
        drawPixelSprite(ctx, this.matrix, this.x, this.y, this.pixelSize, { 1: this.color });
        ctx.globalAlpha = 1.0; // 恢复不透明
    }
}


// 游戏逻辑
function init() {
    player.y = canvas.height - player.height;
    player.dy = 0;
    obstacles = [];
    clouds = [];
    background.init(); // 初始化背景
    score = 0;
    spawnTimer = 0;
    gameSpeed = 5;
    spawnRate = initialSpawnRate;
    gameRunning = true;
    scoreElement.innerText = "00000";
    gameOverElement.classList.add('hidden');
    
    // 清除之前的动画循环，防止多次点击导致加速
    if (animationId) cancelAnimationFrame(animationId);
    requestAnimationFrame(animate);
}

function animate() {
    if (!gameRunning) return;
    
    animationId = requestAnimationFrame(animate);
    
    // 绘制背景 (包含清屏)
    background.update();
    background.drawSky(); // 1. 先画天空和星星

    // 绘制和更新云朵（背景，但在城市后面）
    if (Math.random() < 0.005) {
        clouds.push(new Cloud());
    }
    for (let i = 0; i < clouds.length; i++) {
        clouds[i].update();
        if (clouds[i].x < -50) {
            clouds.splice(i, 1);
            i--;
        }
    }
    
    background.drawCity(); // 2. 再画城市，遮挡云朵

    // 绘制角色
    player.update();

    // 生成障碍物
    spawnTimer++;
    if (spawnTimer > spawnRate) {
        obstacles.push(new Obstacle());
        spawnTimer = 0;
        // 随机化生成间隔，并随着游戏速度加快稍微减小间隔
        spawnRate = initialSpawnRate - Math.random() * 40 - (gameSpeed - 5) * 2;
        if (spawnRate < 40) spawnRate = 40; // 最小间隔
    }

    // 更新障碍物
    for (let i = 0; i < obstacles.length; i++) {
        let obs = obstacles[i];
        obs.update();

        // 移除超出屏幕的障碍物
        if (obs.x + obs.width < 0) {
            obstacles.splice(i, 1);
            i--;
            score += 10;
            scoreElement.innerText = score.toString().padStart(5, '0');
            
            // 增加难度：每100分速度增加
            if (score % 100 === 0) {
                gameSpeed += 0.2;
                // 设置速度上限
                if (gameSpeed > 15) gameSpeed = 15;
            }
        }

        // 碰撞检测
        // 碰撞箱微调：角色和障碍物都稍微往里收一点
        if (
            player.x + 20 < obs.x + obs.width - 10 &&
            player.x + player.width - 20 > obs.x + 10 &&
            player.y + 15 < obs.y + obs.height - 5 &&
            player.y + player.height > obs.y + 10
        ) {
            gameOver();
        }
    }
}

function gameOver() {
    gameRunning = false;
    cancelAnimationFrame(animationId);
    gameOverElement.classList.remove('hidden');
}

// 事件监听
function handleJump(e) {
    // 只有当按下空格或上箭头，且不是点击按钮时才触发
    if (e.type === 'keydown') {
        // 增加对 e.key === ' ' 和 keyCode === 32 的检查，兼容各种输入法和浏览器
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === ' ' || e.keyCode === 32) {
            e.preventDefault(); // 防止页面滚动
            if (gameRunning) {
                player.jump();
            } else {
                // 游戏未运行（初始状态或结束状态），按键开始/重开
                init();
            }
        }
    } else if (e.type === 'touchstart' || e.type === 'mousedown') {
        // 如果点击的是按钮，不触发跳跃
        if (e.target === restartBtn) return;
        
        if (gameRunning) {
            player.jump();
        } else {
             init();
        }
    }
}

document.addEventListener('keydown', handleJump);
canvas.addEventListener('touchstart', handleJump);
canvas.addEventListener('mousedown', handleJump);

restartBtn.addEventListener('click', (e) => {
    e.stopPropagation(); // 防止冒泡触发 canvas 点击
    init();
});

// 自动开始
init();
