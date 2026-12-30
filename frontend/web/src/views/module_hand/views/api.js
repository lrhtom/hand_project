import { api } from '../services/session.js';

export const apiDictionary = {
  save_avatar: '/api/save_avatar',
  get_people_count: '/api/get_people_count',
  delete_account: '/api/delete_account',
  get_daily_quiz: '/api/daily_quiz',
  get_marathon: '/api/get_marathon',
  get_marathon_quiz: '/api/get_marathon_quiz',
  submit_marathon_ranking: '/api/submit_marathon_ranking',
  get_all_shop_item: '/api/get_all_shop_item',
  buy_thing: '/api/buy_thing',
  get_comment: '/api/get_comment',
  add_comment: '/api/add_comment',
};

export async function get_inf(url) {
  const response = await api.get(url);
  return response.data;
}

export async function set_inf(url, data) {
  const response = await api.post(url, { data });
  return response.data;
}
