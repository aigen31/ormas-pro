<?php

use Carbon_Fields\Container;
use Carbon_Fields\Field;

Container::make('post_meta', 'Специалисты')
  ->where('post_type', '=', 'team')
  ->add_fields([
    Field::make('image', 'specialist_photo', 'Фото')->set_type('image')->set_width(20),
    Field::make('text', 'specialist_position', 'Должность')->set_width(20),
    Field::make('text', 'specialist_education', 'Образование')->set_width(20),
    Field::make('separator', 'specialist_video_separator', 'Видеовизитка'),
    Field::make('file', 'specialist_video', 'Видеовизитка (файл)')
      ->set_type('video')
      ->set_value_type('id')
      ->set_help_text('MP4/WebM, вертикальное 9:16. Используется, если ниже не заполнена ссылка Rutube. На десктопе и планшете карточка закреплена в правом нижнем углу, на мобильном — встроена в страницу специалиста.')
      ->set_width(100),
    Field::make('text', 'specialist_video_rutube', 'Видеовизитка (ссылка Rutube)')
      ->set_attribute('placeholder', 'https://rutube.ru/video/...')
      ->set_help_text('Вставьте ссылку на видео Rutube. Если поле заполнено, оно заменяет загруженный файл. Чтобы вернуться к файлу, очистите это поле.')
      ->set_width(100),
    Field::make('separator', 'certificates_separator', 'Сертификаты'),
    Field::make('media_gallery', 'certificates_specialist', 'Список сертификатов'),
    Field::make('textarea', 'specialist_description', 'Описание')->set_width(100),
    Field::make('media_gallery', 'specialist_certificates', 'Сертификаты')->set_width(100),
    Field::make('complex', 'specialist_additional_services', 'Услуги')
      ->add_fields([
        Field::make('text', 'specialist_additional_services_title', 'Название')->set_width(100)
      ])->set_width(100),
    Field::make('complex', 'specialist_additional_education', 'Дополнительное образование')
      ->add_fields([
        Field::make('text', 'specialist_additional_education_title', 'Название')->set_width(100)
      ])->set_width(100),
    Field::make('complex', 'specialist_experience', 'Опыт работы')
      ->add_fields([
        Field::make('text', 'specialist_experience_title', 'Название')->set_width(100)
      ])->set_width(100),
    Field::make('complex', 'specialist_reviews', 'Отзывы')
      ->add_fields([
        Field::make('text', 'specialist_reviews_rating', 'Оценка')
          ->set_attribute('type', 'number')
          ->set_attribute('min', '1')
          ->set_attribute('max', '5'),
        Field::make('text', 'specialist_reviews_title', 'Заголовок'),
        Field::make('rich_text', 'specialist_reviews_content', 'Текст отзыва')
      ])
      ->set_layout('tabbed-horizontal')
      ->set_width(100)
  ]);
