<?php
/**
 * Dev-режим проверки форм: отключение капчи для администраторов.
 *
 * Включается в админке: «Настройки темы → Dev-режим».
 * Капча не проверяется только для пользователей с правом manage_options,
 * посетители сайта продолжают проходить проверку.
 */

/**
 * @return bool true, если dev-режим включён и текущий пользователь — администратор.
 */
function ormas_forms_dev_mode()
{
  if (! function_exists('carbon_get_theme_option')) {
    return false;
  }

  if (! carbon_get_theme_option('options_dev_forms_no_captcha')) {
    return false;
  }

  return current_user_can('manage_options');
}

/**
 * Предупреждение в админке, чтобы dev-режим не забыли выключить.
 */
add_action('admin_notices', function () {
  if (! function_exists('carbon_get_theme_option')) {
    return;
  }
  if (! carbon_get_theme_option('options_dev_forms_no_captcha')) {
    return;
  }
  echo '<div class="notice notice-warning"><p><strong>Dev-режим форм включён.</strong> Капча не проверяется для администраторов — так удобно тестировать заявки. Не забудьте выключить режим на боевом сайте.</p></div>';
});
