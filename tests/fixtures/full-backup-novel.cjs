'use strict';

// Synthetic snapshots in the same shape written by novel/index.html → saveData().
module.exports = function library() {
    const titles = ['合成灯塔', '合成潮汐'];
    const books = titles.map((title, index) => ({
        id: 'book_' + (10 + index), title, lastModified: 1700000000000 + index,
        novel: { title, worldView: '未完成的设定稿' + index, negativePrompt: '合成限制', isAdultMode: false },
        characters: [{ name: '测试人物', description: '合成设定', notes: ['留存扩展字段'] }],
        chapters: [{
            title: '测试章节', content: '测试用正文' + index, summary: '测试梗概', wordCount: 6,
            comments: [{ user: '示例读者', content: '测试用书评', replies: [{ content: '测试用回复' }] }],
            tempContent: '合成草稿', tempTitle: '另一稿', isEditing: false
        }],
        localSettings: { providerId: 'offline', model: 'writer', reviewModel: 'review', commentModel: 'comment' },
        wordCountTarget: 2500, wordCount: 6
    }));
    return {
        version: 1, currentBookId: books[1].id,
        globalSettings: { activeProviderId: 'offline', providers: [{
            id: 'offline', name: '离线合成', apiUrl: 'https://never-called.invalid', apiKey: 'SYNTHETIC-NOVEL-ONLY'
        }] },
        books, extraMetadata: { nested: [false, 0, '', null] }
    };
};
