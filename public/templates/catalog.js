export const templates = {
  'christmas-tree': { name: '3D 圣诞树', subject: '圣诞树', icon: 'tree', title: 'Merry Christmas', version: 1 },
  'particle-heart': { name: '3D 粒子爱心', subject: '爱心', icon: 'heart', title: 'For You', startsScattered: true, version: 1 },
};

export const defaultTemplate = 'christmas-tree';
export const greetingSize = { min: 60, max: 150, step: 5, default: 100 };
export const limits = { photos: 8, backgrounds: 4, photoBytes: 5 * 1024 ** 2, musicBytes: 15 * 1024 ** 2, photoCaption: 120 };
export const photoFrames = { cream: '奶油白', starlight: '鎏金星光', gingham: '冬青格纹', rose: '玫瑰小花' };
export const defaultPhotoFrame = 'starlight';
export const defaultMusic = { name: '冬夜铃声', url: '/assets/winter-bells.wav' };
